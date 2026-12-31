import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { resolveRoot } from '../../drive-path'
import type { FileStorageOptions } from '../../types'

export const baiduUserAgent = 'pan.baidu.com'

const baiduAppRoot = '/apps/keepcape'
const baiduFileEndpoint = 'https://pan.baidu.com/rest/2.0/xpan/file'

export type BaiduMeta = {
  isdir: number
  dlink?: string
}

export type BaiduClient = {
  httpClient: IHttpClient
  fullPath: (path: string) => string
  meta: (path: string, withDlink?: boolean) => Promise<BaiduMeta | undefined>
  ensureParents: (filePath: string) => Promise<void>
  deletePath: (path: string) => Promise<void>
  postForm: (method: string, fields: Record<string, string>, query?: Record<string, string>) => Promise<unknown>
  fetchJson: (url: string, init?: RequestInit) => Promise<unknown>
}

export const baiduHeaders = (extra?: HeadersInit) => {
  const headers = new Headers(extra)
  headers.set('User-Agent', baiduUserAgent)
  return headers
}

export const readBaiduErrno = (body: unknown) => {
  if (!body || typeof body !== 'object') {
    return -1
  }
  if ('errno' in body) {
    const errno = Number(body.errno)
    return Number.isFinite(errno) ? errno : -1
  }
  if ('error_code' in body) {
    const errno = Number(body.error_code)
    return Number.isFinite(errno) ? errno : -1
  }
  return -1
}

export const isBaiduMissing = (errno: number) =>
  errno === -9 || errno === 12 || errno === 31066 || errno === 31190 || errno === 31202

const isBaiduDirExists = (errno: number) => errno === -8 || errno === 102 || errno === 31061

export const failBaidu = (errno: number): never => {
  throw new Error(`Baidu Netdisk request failed: ${errno}`)
}

const fileUrl = (method: string, query: Record<string, string> = {}) => {
  const url = new URL(baiduFileEndpoint)
  url.searchParams.set('method', method)
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value)
  }
  return url.toString()
}

const readJson = async (response: Response) => {
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`Baidu Netdisk request failed: ${response.status}`)
  }
  if (!text.trim()) {
    throw new Error('Baidu Netdisk returned an empty body')
  }
  return JSON.parse(text) as unknown
}

const asRecord = (body: unknown) => (body && typeof body === 'object' ? (body as Record<string, unknown>) : undefined)

const readMeta = (body: unknown): BaiduMeta | undefined => {
  const record = asRecord(body)
  if (!record) {
    return undefined
  }
  const list = Array.isArray(record.list) ? record.list : undefined
  const item = asRecord(list?.[0]) ?? record
  const dlink = typeof item.dlink === 'string' ? item.dlink : undefined
  return { isdir: Number(item.isdir) === 1 ? 1 : 0, dlink }
}

/** One Baidu client. Paths stay under `/apps/keepcape/{root}`. */
export const createBaiduClient = (options: FileStorageOptions): BaiduClient => {
  const httpClient = options.httpClient
  const root = resolveRoot(options.root)
  const createdDirs = new Set<string>()

  const fetchBaidu = (url: string, init?: RequestInit) =>
    httpClient.fetch(url, { ...init, headers: baiduHeaders(init?.headers) })

  const fetchJson = async (url: string, init?: RequestInit) => readJson(await fetchBaidu(url, init))

  const postForm = async (method: string, fields: Record<string, string>, query: Record<string, string> = {}) => {
    const body = new URLSearchParams(fields)
    return fetchJson(fileUrl(method, query), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    })
  }

  const fullPath = (path: string) => {
    const suffix = path.split('/').filter(Boolean).join('/')
    const prefix = `${baiduAppRoot}/${root.join('/')}`
    return suffix ? `${prefix}/${suffix}` : prefix
  }

  const meta = async (path: string, withDlink = false) => {
    const body = await fetchJson(fileUrl('meta', { path, dlink: withDlink ? '1' : '0' }))
    const errno = readBaiduErrno(body)
    if (isBaiduMissing(errno)) {
      return undefined
    }
    if (errno !== 0) {
      failBaidu(errno)
    }
    return readMeta(body)
  }

  const createDir = async (path: string) => {
    if (createdDirs.has(path)) {
      return
    }
    const body = await postForm('create', {
      path,
      size: '0',
      isdir: '1',
      rtype: '0',
    })
    const errno = readBaiduErrno(body)
    if (errno !== 0 && !isBaiduDirExists(errno)) {
      failBaidu(errno)
    }
    createdDirs.add(path)
  }

  const ensureParents = async (filePath: string) => {
    const segments = filePath.split('/').filter(Boolean)
    segments.pop()
    let current = ''
    for (const segment of segments) {
      current += `/${segment}`
      if (current === '/apps' || current === baiduAppRoot) {
        continue
      }
      await createDir(current)
    }
  }

  const deletePath = async (path: string) => {
    const body = await postForm(
      'filemanager',
      { async: '0', filelist: JSON.stringify([path]) },
      { opera: 'delete' },
    )
    const errno = readBaiduErrno(body)
    if (errno === 0 || isBaiduMissing(errno)) {
      const info = asRecord(body)?.info
      const itemErrno = Array.isArray(info) ? readBaiduErrno(info[0]) : 0
      if (itemErrno === 0 || isBaiduMissing(itemErrno) || itemErrno === -1) {
        return
      }
      failBaidu(itemErrno)
    }
    failBaidu(errno)
  }

  return { httpClient, fullPath, meta, ensureParents, deletePath, postForm, fetchJson }
}
