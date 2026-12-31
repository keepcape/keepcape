import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { resolveRoot } from '../../drive-path'

export const officialStorageFullCode = 301

export type OfficialFileStorageOptions = {
  httpClient: IHttpClient
  apiBaseUrl: string
  root?: string
}

export type OfficialClient = {
  httpClient: IHttpClient
  fullPath: (path: string) => string
  stat: (path: string) => Promise<boolean>
  getUrl: (path: string) => Promise<string | undefined>
  putUrl: (path: string, size: number) => Promise<string>
  deletePath: (path: string) => Promise<void>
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

const asRecord = (body: unknown) => (body && typeof body === 'object' ? (body as Record<string, unknown>) : undefined)

const readUrl = (body: unknown) => {
  const record = asRecord(body)
  if (!record) {
    return ''
  }
  if (typeof record.url === 'string' && record.url) {
    return record.url
  }
  if (typeof record.data === 'string' && record.data) {
    return record.data
  }
  const data = asRecord(record.data)
  return typeof data?.url === 'string' ? data.url : ''
}

const readCode = (body: unknown) => {
  const code = asRecord(body)?.code
  return typeof code === 'number' ? code : undefined
}

const readJson = async (response: Response) => {
  const text = await response.text()
  if (!text.trim()) {
    return undefined
  }
  return JSON.parse(text) as unknown
}

/** One official object client. Paths stay under `/{root}`. */
export const createOfficialClient = (options: OfficialFileStorageOptions): OfficialClient => {
  const httpClient = options.httpClient
  const apiBaseUrl = normalizeBaseUrl(options.apiBaseUrl)
  const root = resolveRoot(options.root)

  const post = (route: string, payload: unknown) =>
    httpClient.fetch(`${apiBaseUrl}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })

  const fullPath = (path: string) => {
    const suffix = path.split('/').filter(Boolean).join('/')
    const prefix = root.join('/')
    return suffix ? `${prefix}/${suffix}` : prefix
  }

  const stat = async (path: string) => {
    const response = await post('/reader/oss/objects/stat', { path })
    if (response.status === 404) {
      await response.body?.cancel()
      return false
    }
    if (!response.ok) {
      await response.body?.cancel()
      failOfficial(response.status)
    }
    await response.body?.cancel()
    return true
  }

  const getUrl = async (path: string) => {
    const response = await post('/reader/oss/objects/geturl', { path })
    if (response.status === 404) {
      await response.body?.cancel()
      return undefined
    }
    const body = await readJson(response)
    if (!response.ok) {
      failOfficial(readCode(body) ?? response.status)
    }
    const url = readUrl(body)
    if (!url) {
      failOfficial('download url is missing')
    }
    return url
  }

  const putUrl = async (path: string, size: number) => {
    const response = await post('/reader/oss/objects/puturl', { path, size })
    const body = await readJson(response)
    const code = readCode(body)
    if (response.status === officialStorageFullCode || code === officialStorageFullCode) {
      failOfficial(officialStorageFullCode)
    }
    if (!response.ok) {
      failOfficial(code ?? response.status)
    }
    const url = readUrl(body)
    if (!url) {
      failOfficial('upload url is missing')
    }
    return url
  }

  const deletePath = async (path: string) => {
    const response = await post('/reader/oss/objects/delete', { path })
    if (response.status === 404) {
      await response.body?.cancel()
      return
    }
    if (!response.ok) {
      await response.body?.cancel()
      failOfficial(response.status)
    }
    await response.body?.cancel()
  }

  return { httpClient, fullPath, stat, getUrl, putUrl, deletePath }
}
