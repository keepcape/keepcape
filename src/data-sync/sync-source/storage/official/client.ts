import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { resolveRoot } from '../../drive-path'

export const officialStorageFullCode = 301

const apiTimeoutMs = 60_000
export const officialTransferTimeoutMs = 600_000

/** InvalidAccessToken, AccessTokenExpired, NotLogin. The server sends these with HTTP 200. */
const authFailureCodes = new Set([17, 18, 34])

export type OfficialStorageCallbacks = {
  /** The account has no official storage left. */
  onStorageFull?: () => void
  /** A book file or cover changed account usage. Receives the new total in bytes. */
  onUsageChange?: (currentFileLength: number) => void
}

export type OfficialFileStorageOptions = OfficialStorageCallbacks & {
  httpClient: IHttpClient
  apiBaseUrl: string
  root?: string
}

export type OfficialClient = {
  httpClient: IHttpClient
  fullPath: (path: string) => string
  stat: (path: string) => Promise<boolean>
  getUrl: (path: string) => Promise<string | undefined>
  putUrl: (path: string, size: number) => Promise<{ url: string; currentFileLength?: number }>
  /** Resolves to the account usage after the delete, when the server reports it. */
  deletePath: (path: string) => Promise<number | undefined>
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

const normalizeBaseUrl = (apiBaseUrl: string) => apiBaseUrl.replace(/\/+$/, '')

/** Official API hosts need the caller authorize callback. Pre-signed OSS URLs do not. */
export const isOfficialApiUrl = (input: RequestInfo | URL, apiBaseUrl: string) => {
  try {
    const request = new URL(requestUrl(input))
    const api = new URL(normalizeBaseUrl(apiBaseUrl))
    return request.origin === api.origin
  } catch {
    return false
  }
}

/** Sends official API calls through the authorized client, and pre-signed URLs through the raw client. */
export const wrapOfficialHttpClient = (
  authorized: IHttpClient,
  raw: IHttpClient,
  apiBaseUrl: string,
): IHttpClient => ({
  get: (url, options) => (isOfficialApiUrl(url, apiBaseUrl) ? authorized.get(url, options) : raw.get(url, options)),
  post: (url, data, options) =>
    isOfficialApiUrl(url, apiBaseUrl) ? authorized.post(url, data, options) : raw.post(url, data, options),
  getRange: (url, range, options) =>
    isOfficialApiUrl(url, apiBaseUrl) ? authorized.getRange(url, range, options) : raw.getRange(url, range, options),
  fetch: (input, init) => (isOfficialApiUrl(input, apiBaseUrl) ? authorized.fetch(input, init) : raw.fetch(input, init)),
})

export const failOfficial = (detail: string | number): never => {
  throw new Error(`Official OSS request failed: ${detail}`)
}

/** Aborts a request after `timeoutMs`. Call `clear` once the body is consumed. */
export const startTimeout = (timeoutMs: number) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  return { signal: controller.signal, clear: () => clearTimeout(timer) }
}

const asRecord = (body: unknown) => (body && typeof body === 'object' ? (body as Record<string, unknown>) : undefined)

/** Controller replies are camelCase. Auth and global error replies are PascalCase. */
const field = (body: unknown, name: string) => {
  const record = asRecord(body)
  if (!record) {
    return undefined
  }
  return record[name] ?? record[name.charAt(0).toUpperCase() + name.slice(1)]
}

const readUrl = (body: unknown) => {
  const url = field(body, 'url')
  if (typeof url === 'string' && url) {
    return url
  }
  const data = field(body, 'data')
  if (typeof data === 'string' && data) {
    return data
  }
  const nested = field(data, 'url')
  return typeof nested === 'string' ? nested : ''
}

const readUsage = (body: unknown) => {
  const usage = field(body, 'currentFileLength') ?? field(field(body, 'data'), 'currentFileLength')
  return typeof usage === 'number' && Number.isFinite(usage) ? usage : undefined
}

const readCode = (body: unknown) => {
  const code = field(body, 'code')
  return typeof code === 'number' ? code : undefined
}

const isFailure = (body: unknown) => field(body, 'success') === false

const parseJson = (text: string) => {
  if (!text.trim()) {
    return undefined
  }
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

/** Turns an HTTP 200 auth failure into 401 so the authorized client refreshes the token once. */
export const withOfficialAuthChallenge = (httpClient: IHttpClient): IHttpClient => ({
  get: (url, options) => httpClient.get(url, options),
  post: (url, data, options) => httpClient.post(url, data, options),
  getRange: (url, range, options) => httpClient.getRange(url, range, options),
  fetch: async (input, init) => {
    const response = await httpClient.fetch(input, init)
    if (!response.ok) {
      return response
    }
    const text = await response.text()
    const body = parseJson(text)
    const isAuthFailure = isFailure(body) && authFailureCodes.has(readCode(body) ?? 0)
    return new Response(text || null, {
      status: isAuthFailure ? 401 : response.status,
      headers: { 'Content-Type': 'application/json' },
    })
  },
})

/** One official object client. Paths stay under `/{root}`. */
export const createOfficialClient = (options: OfficialFileStorageOptions): OfficialClient => {
  const httpClient = options.httpClient
  const apiBaseUrl = normalizeBaseUrl(options.apiBaseUrl)
  const root = resolveRoot(options.root)

  const post = async (route: string, payload: unknown) => {
    const timeout = startTimeout(apiTimeoutMs)
    try {
      const response = await httpClient.fetch(`${apiBaseUrl}${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: timeout.signal,
      })
      const body = parseJson(await response.text())
      return { status: response.status, isOk: response.ok && !isFailure(body), body }
    } finally {
      timeout.clear()
    }
  }

  const fail = (result: { status: number; body: unknown }): never => {
    const description = field(result.body, 'description')
    const code = readCode(result.body) ?? result.status
    return failOfficial(typeof description === 'string' && description ? `${code} ${description}` : code)
  }

  const fullPath = (path: string) => {
    const suffix = path.split('/').filter(Boolean).join('/')
    const prefix = root.join('/')
    return suffix ? `${prefix}/${suffix}` : prefix
  }

  const stat = async (path: string) => {
    const result = await post('/reader/oss/objects/stat', { path })
    if (result.status === 404) {
      return false
    }
    if (!result.isOk) {
      fail(result)
    }
    return true
  }

  const getUrl = async (path: string) => {
    const result = await post('/reader/oss/objects/geturl', { path })
    if (result.status === 404) {
      return undefined
    }
    if (!result.isOk) {
      fail(result)
    }
    const url = readUrl(result.body)
    if (!url) {
      failOfficial('download url is missing')
    }
    return url
  }

  const putUrl = async (path: string, size: number) => {
    const result = await post('/reader/oss/objects/puturl', { path, size })
    if (result.status === officialStorageFullCode || readCode(result.body) === officialStorageFullCode) {
      options.onStorageFull?.()
      failOfficial(officialStorageFullCode)
    }
    if (!result.isOk) {
      fail(result)
    }
    const url = readUrl(result.body)
    if (!url) {
      failOfficial('upload url is missing')
    }
    return { url, currentFileLength: readUsage(result.body) }
  }

  const deletePath = async (path: string) => {
    const result = await post('/reader/oss/objects/delete', { path })
    if (result.status === 404) {
      return undefined
    }
    if (!result.isOk) {
      fail(result)
    }
    return readUsage(result.body)
  }

  return { httpClient, fullPath, stat, getUrl, putUrl, deletePath }
}
