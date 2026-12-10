import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { readNetdiskAccessToken } from '@/netdisk/netdiskCredentials'
import { hasHostContext } from '@/hostContext'
import { lookupBookshelfResource } from '@/reader/lookupBookshelfResource'

export class BaiduAuthError extends Error {
  constructor() {
    super('Could not authorize Baidu Netdisk')
    this.name = 'BaiduAuthError'
  }
}

/** Baidu returns `errno` in a 200 body. These values mean the access token must be refreshed. */
const BAIDU_AUTH_ERRNOS = [-6, 110, 111] as const

export class BaiduApiError extends Error {
  readonly errno: number

  constructor(errno: number) {
    super(`Baidu Netdisk error ${errno}`)
    this.name = 'BaiduApiError'
    this.errno = errno
  }
}

export const isBaiduAuthErrno = (errno: number) =>
  (BAIDU_AUTH_ERRNOS as readonly number[]).includes(errno)

export const assertBaiduOk = (body: unknown) => {
  const errno = readBaiduErrno(body)
  if (errno === 0) {
    return
  }
  throw new BaiduApiError(errno)
}

const readBaiduErrno = (body: unknown) => {
  if (!body || typeof body !== 'object' || !('errno' in body)) {
    return -1
  }
  const errno = Number(body.errno)
  return Number.isFinite(errno) ? errno : -1
}

export const isBaiduUnauthorized = (error: unknown) => {
  if (error instanceof BaiduAuthError) {
    return false
  }
  if (error instanceof BaiduApiError) {
    return isBaiduAuthErrno(error.errno)
  }
  if (!error || typeof error !== 'object') {
    return false
  }
  const status = 'status' in error ? Number(error.status) : Number.NaN
  if (status === 401) {
    return true
  }
  const message = 'message' in error ? String(error.message) : ''
  return /status:\s*401\b/.test(message)
}

/** Access token stored on this device. The refresh token stays on the server. */
export const baiduAccessToken = async (forceRefresh = false) => {
  if (!hasHostContext()) {
    return ''
  }
  return readNetdiskAccessToken('baidu', forceRefresh)
}

export const isBaiduShelfFile = async (options?: FileUrlParserOptions) => {
  const simpleId = options?.id?.trim()
  if (!simpleId) {
    return false
  }
  const resource = await lookupBookshelfResource({ simpleId })
  return resource?.from === 'baidu'
}

export const baiduShelfFileId = async (options?: FileUrlParserOptions) => {
  const simpleId = options?.id?.trim()
  if (!simpleId) {
    return ''
  }
  const resource = await lookupBookshelfResource({ simpleId })
  if (resource?.from !== 'baidu') {
    return ''
  }
  return resource.customFileId?.trim() ?? ''
}
