import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { resolveRoot } from '../../drive-path'
import type { FileStorageOptions } from '../../types'

const aliyunDriveApiHost = 'https://openapi.alipan.com'
const aliyunDriveRootId = 'root'

export type AliyunDriveFile = {
  fileId: string
  type: string
  name?: string
}

export type AliyunDriveClient = {
  httpClient: IHttpClient
  fullPath: (path: string) => string
  driveId: () => Promise<string>
  getByPath: (path: string) => Promise<AliyunDriveFile | undefined>
  ensureParents: (filePath: string) => Promise<string>
  deleteFile: (fileId: string) => Promise<void>
  postJson: (route: string, payload: unknown) => Promise<unknown>
}

const requestUrl = (input: RequestInfo | URL) => {
  if (typeof input === 'string') {
    return input
  }
  if (input instanceof URL) {
    return input.href
  }
  return input.url
}

/** OpenAPI hosts need a bearer token. Upload and download URLs are already pre-signed. */
export const isAliyunDriveApiUrl = (input: RequestInfo | URL) => {
  try {
    const hostname = new URL(requestUrl(input)).hostname
    return hostname === 'openapi.alipan.com' || hostname === 'openapi.aliyundrive.com'
  } catch {
    return false
  }
}

/** Sends OpenAPI calls through the authorized client, and pre-signed URLs through the raw client. */
export const wrapAliyunDriveHttpClient = (authorized: IHttpClient, raw: IHttpClient): IHttpClient => ({
  get: (url, options) => (isAliyunDriveApiUrl(url) ? authorized.get(url, options) : raw.get(url, options)),
  post: (url, data, options) => (isAliyunDriveApiUrl(url) ? authorized.post(url, data, options) : raw.post(url, data, options)),
  getRange: (url, range, options) =>
    isAliyunDriveApiUrl(url) ? authorized.getRange(url, range, options) : raw.getRange(url, range, options),
  fetch: (input, init) => (isAliyunDriveApiUrl(input) ? authorized.fetch(input, init) : raw.fetch(input, init)),
})

export const failAliyunDrive = (detail: string | number): never => {
  throw new Error(`Aliyun Drive request failed: ${detail}`)
}

const asRecord = (body: unknown) => (body && typeof body === 'object' ? (body as Record<string, unknown>) : undefined)

export const readAliyunDriveCode = (body: unknown) => {
  const code = asRecord(body)?.code
  return typeof code === 'string' ? code : ''
}

export const isAliyunDriveMissing = (code: string) => code === 'NotFound' || code.startsWith('NotFound.')

const isAliyunDriveExists = (code: string) =>
  code === 'AlreadyExist' || code.startsWith('AlreadyExist.') || code === 'Conflict' || code.startsWith('Conflict.')

const readFile = (body: unknown): AliyunDriveFile | undefined => {
  const record = asRecord(body)
  const fileId = typeof record?.file_id === 'string' ? record.file_id : ''
  if (!fileId) {
    return undefined
  }
  return {
    fileId,
    type: typeof record?.type === 'string' ? record.type : 'file',
    name: typeof record?.name === 'string' ? record.name : undefined,
  }
}

const readDriveId = (body: unknown) => {
  const record = asRecord(body)
  for (const key of ['default_drive_id', 'resource_drive_id', 'backup_drive_id']) {
    const value = record?.[key]
    if (typeof value === 'string' && value) {
      return value
    }
  }
  return ''
}

/** One Aliyun Drive client. Paths stay under `/{root}`. */
export const createAliyunDriveClient = (options: FileStorageOptions): AliyunDriveClient => {
  const httpClient = options.httpClient
  const root = resolveRoot(options.root)
  const folderIds = new Map<string, string>()
  let cachedDriveId = ''

  const postJson = async (route: string, payload: unknown) => {
    const response = await httpClient.fetch(`${aliyunDriveApiHost}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload ?? {}),
    })
    const text = await response.text()
    const body = text.trim() ? (JSON.parse(text) as unknown) : {}
    if (!response.ok) {
      const code = readAliyunDriveCode(body)
      const error = new Error(`Aliyun Drive request failed: ${code || response.status}`) as Error & { code?: string }
      error.code = code
      throw error
    }
    return body
  }

  const driveId = async () => {
    if (cachedDriveId) {
      return cachedDriveId
    }
    const next = readDriveId(await postJson('/adrive/v1.0/user/getDriveInfo', {}))
    if (!next) {
      throw new Error('Aliyun Drive id is missing')
    }
    cachedDriveId = next
    return cachedDriveId
  }

  const fullPath = (path: string) => {
    const suffix = path.split('/').filter(Boolean).join('/')
    const prefix = `/${root.join('/')}`
    return suffix ? `${prefix}/${suffix}` : prefix
  }

  const getByPath = async (path: string) => {
    try {
      return readFile(await postJson('/adrive/v1.0/openFile/get_by_path', { drive_id: await driveId(), file_path: path }))
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
      if (isAliyunDriveMissing(code)) {
        return undefined
      }
      throw error
    }
  }

  const createFolder = async (parentId: string, name: string, path: string) => {
    try {
      const created = readFile(
        await postJson('/adrive/v1.0/openFile/create', {
          drive_id: await driveId(),
          parent_file_id: parentId,
          name,
          type: 'folder',
          check_name_mode: 'refuse',
        }),
      )
      if (!created) {
        throw new Error('Aliyun Drive folder create returned no id')
      }
      folderIds.set(path, created.fileId)
      return created.fileId
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
      if (!isAliyunDriveExists(code)) {
        throw error
      }
      const existing = await getByPath(path)
      if (!existing || existing.type !== 'folder') {
        throw new Error('Aliyun Drive folder is missing')
      }
      folderIds.set(path, existing.fileId)
      return existing.fileId
    }
  }

  const ensureFolder = async (parentId: string, name: string, path: string) => {
    const cached = folderIds.get(path)
    if (cached) {
      return cached
    }
    const existing = await getByPath(path)
    if (existing?.type === 'folder') {
      folderIds.set(path, existing.fileId)
      return existing.fileId
    }
    return createFolder(parentId, name, path)
  }

  const ensureParents = async (filePath: string) => {
    const segments = filePath.split('/').filter(Boolean)
    segments.pop()
    let parentId = aliyunDriveRootId
    let current = ''
    for (const segment of segments) {
      current += `/${segment}`
      parentId = await ensureFolder(parentId, segment, current)
    }
    return parentId
  }

  const deleteFile = async (fileId: string) => {
    try {
      await postJson('/adrive/v1.0/openFile/delete', { drive_id: await driveId(), file_id: fileId })
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
      if (isAliyunDriveMissing(code)) {
        return
      }
      throw error
    }
  }

  return { httpClient, fullPath, driveId, getByPath, ensureParents, deleteFile, postJson }
}
