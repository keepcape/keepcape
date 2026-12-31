import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { resolveRoot } from '../../drive-path'
import type { FileStorageOptions } from '../../types'

const encodePath = (segments: string[]) => segments.map((segment) => encodeURIComponent(segment)).join('/')

export const fail = (response: Response): never => {
  throw new Error(`OneDrive request failed: ${response.status}`)
}

export type OneDriveClient = {
  httpClient: IHttpClient
  itemUrl: (path: string) => string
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

/** Graph API hosts need a bearer token. Upload-session URLs are already pre-authenticated. */
export const isOneDriveGraphUrl = (input: RequestInfo | URL) => {
  try {
    const hostname = new URL(requestUrl(input)).hostname
    return hostname === 'graph.microsoft.com' || hostname.endsWith('.graph.microsoft.com')
  } catch {
    return false
  }
}

/** Sends Graph calls through the authorized client, and pre-authenticated upload URLs through the raw client. */
export const wrapOneDriveHttpClient = (authorized: IHttpClient, raw: IHttpClient): IHttpClient => ({
  get: (url, options) => (isOneDriveGraphUrl(url) ? authorized.get(url, options) : raw.get(url, options)),
  post: (url, data, options) => (isOneDriveGraphUrl(url) ? authorized.post(url, data, options) : raw.post(url, data, options)),
  getRange: (url, range, options) =>
    isOneDriveGraphUrl(url) ? authorized.getRange(url, range, options) : raw.getRange(url, range, options),
  fetch: (input, init) => (isOneDriveGraphUrl(input) ? authorized.fetch(input, init) : raw.fetch(input, init)),
})

/** One OneDrive client. File storage and listing share it when both are open. */
export const createOneDriveClient = (options: FileStorageOptions): OneDriveClient => {
  const httpClient = options.httpClient
  const root = resolveRoot(options.root)
  const itemUrl = (path: string) =>
    `https://graph.microsoft.com/v1.0/me/drive/root:/${encodePath([...root, ...path.split('/').filter(Boolean)])}`
  return { httpClient, itemUrl }
}
