import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { resolveRoot } from '../../drive-path'
import type { FileStorageOptions } from '../../types'

export const folderMime = 'application/vnd.google-apps.folder'

type DriveFile = {
  id: string
  name: string
  mimeType?: string
  createdTime?: string
  etag?: string
  size?: string
  modifiedTime?: string
}

export const escapeQuery = (value: string) => value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")

export const fail = (response: Response): never => {
  throw new Error(`Google Drive request failed: ${response.status}`)
}

export type GoogleDriveClient = {
  httpClient: IHttpClient
  listFiles: (query: string, fields?: string) => Promise<DriveFile[]>
  locateParent: (directory: string[], create: boolean) => Promise<string | undefined>
}

/** One Google Drive client. Folder ids stay here so storage and listing can share them. */
export const createGoogleDriveClient = (options: FileStorageOptions): GoogleDriveClient => {
  const httpClient = options.httpClient
  const rootSegments = resolveRoot(options.root)
  const folderIds = new Map<string, string>()
  let rootId: string | undefined

  const listFiles = async (query: string, fields = 'nextPageToken,files(id,name,mimeType,createdTime)') => {
    const found: DriveFile[] = []
    const seen = new Set<string>()
    let pageToken = ''
    do {
      const params = new URLSearchParams({
        q: query,
        fields,
        pageSize: '1000',
        spaces: 'drive',
      })
      if (pageToken) {
        params.set('pageToken', pageToken)
      }
      const response = await httpClient.fetch(`https://www.googleapis.com/drive/v3/files?${params}`)
      if (!response.ok) {
        await response.body?.cancel()
        fail(response)
      }
      const body = (await response.json()) as { files?: DriveFile[]; nextPageToken?: string }
      found.push(...(body.files ?? []))
      pageToken = body.nextPageToken ?? ''
      if (pageToken && seen.has(pageToken)) {
        break
      }
      if (pageToken) {
        seen.add(pageToken)
      }
    } while (pageToken)
    return found
  }

  const createFolder = async (parentId: string, name: string) => {
    const response = await httpClient.fetch('https://www.googleapis.com/drive/v3/files', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: folderMime, parents: [parentId] }),
    })
    if (!response.ok) {
      await response.body?.cancel()
      fail(response)
    }
    const created = (await response.json()) as { id?: string }
    if (!created.id) {
      throw new Error('Google Drive folder create returned no id')
    }
    return created.id
  }

  const findFolder = async (parentId: string, name: string): Promise<string | undefined> => {
    const cacheKey = `${parentId}/${name}`
    const cached = folderIds.get(cacheKey)
    if (cached) {
      return cached
    }
    const existing = await listFiles(
      `'${escapeQuery(parentId)}' in parents and name = '${escapeQuery(name)}' and mimeType = '${folderMime}' and trashed = false`,
    )
    const found = existing[0]
    if (!found) {
      return undefined
    }
    folderIds.set(cacheKey, found.id)
    return found.id
  }

  const ensureFolder = async (parentId: string, name: string): Promise<string> => {
    const existing = await findFolder(parentId, name)
    if (existing) {
      return existing
    }
    const created = await createFolder(parentId, name)
    folderIds.set(`${parentId}/${name}`, created)
    return created
  }

  const rootFolder = async (create: boolean): Promise<string | undefined> => {
    if (rootId) {
      return rootId
    }
    let parent = 'root'
    for (const segment of rootSegments) {
      const next = create ? await ensureFolder(parent, segment) : await findFolder(parent, segment)
      if (!next) {
        return undefined
      }
      parent = next
    }
    rootId = parent
    return rootId
  }

  const locateParent = async (directory: string[], create: boolean): Promise<string | undefined> => {
    const start = await rootFolder(create)
    if (!start) {
      return undefined
    }
    let parent = start
    for (const segment of directory) {
      const next = create ? await ensureFolder(parent, segment) : await findFolder(parent, segment)
      if (!next) {
        return undefined
      }
      parent = next
    }
    return parent
  }

  return { httpClient, listFiles, locateParent }
}
