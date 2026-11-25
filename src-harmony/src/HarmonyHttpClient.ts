import { convertBase64ToArrayBuffer } from '@foxycape/core/kernal/common/buffer'
import { HttpClient } from '@foxycape/core/kernal/network/HttpClient'
import type {
  HttpByteRange,
  HttpClientOptions,
  HttpRangeResult,
  IHttpClient,
  ResponseType,
} from '@foxycape/core/kernal/network/IHttpClient'
import { parseContentRange } from '@foxycape/core/kernal/network/contentRange'
import { headersForRedirectHop, redirectTarget } from '@/network/httpRedirect'
import { callHarmony } from './HarmonyBridge'

const MAX_REDIRECTS = 5

type HarmonyHttpResult = {
  status?: number
  headers?: string
  body?: string
  binary?: boolean
  storedBytes?: number
}

type HarmonyHttpCall = {
  requestId: string
  url: string
  httpMethod: string
  headers: string
  data: string
  responseType: string
  path: string
  rangeStart: number
  timeout: number
}

const abortError = () => {
  const error = new Error('The operation was aborted.')
  error.name = 'AbortError'
  return error
}

const isAbortMessage = (error: unknown) => {
  const message = error instanceof Error ? error.message : ''
  return error instanceof Error && error.name === 'AbortError' || /aborted/i.test(message)
}

const asHeaderRecord = (raw: string): Record<string, string> => {
  if (!raw.trim()) {
    return {}
  }
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') {
      return {}
    }
    const record: Record<string, string> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string') {
        record[key] = value
      } else if (Array.isArray(value)) {
        record[key] = value.map((item) => String(item)).join(', ')
      } else if (value != null) {
        record[key] = String(value)
      }
    }
    return record
  } catch {
    return {}
  }
}

const headerValue = (headers: Record<string, string>, name: string) => {
  const found = Object.entries(headers).find(([key]) => key.toLowerCase() === name)
  return found?.[1] ?? ''
}

const readResult = (value: HarmonyHttpResult | undefined): Required<HarmonyHttpResult> => ({
  status: typeof value?.status === 'number' ? value.status : 0,
  headers: typeof value?.headers === 'string' ? value.headers : '',
  body: typeof value?.body === 'string' ? value.body : '',
  binary: value?.binary === true,
  storedBytes: typeof value?.storedBytes === 'number' && value.storedBytes > 0 ? value.storedBytes : 0,
})

const bodyText = (result: Required<HarmonyHttpResult>) => {
  if (!result.binary) {
    return result.body
  }
  if (!result.body) {
    return ''
  }
  const bytes = new Uint8Array(convertBase64ToArrayBuffer(result.body))
  return new TextDecoder().decode(bytes)
}

const assertOk = (result: Required<HarmonyHttpResult>) => {
  const status = result.status
  if (status >= 200 && status < 300) {
    return
  }
  const detail = bodyText(result)
  const suffix = detail ? `,message: ${detail}` : ''
  if (status === 404) {
    throw new Error(`File not found! status: ${status}${suffix}`)
  }
  if (status === 403) {
    throw new Error(`Forbidden! status: ${status}${suffix}`)
  }
  if (status === 401) {
    throw new Error(`Unauthorized! status: ${status}${suffix}`)
  }
  throw new Error(`HTTP error! status: ${status}${suffix}`)
}

const decodeBytes = (result: Required<HarmonyHttpResult>) => {
  if (!result.body) {
    return new Uint8Array(0)
  }
  return new Uint8Array(convertBase64ToArrayBuffer(result.body))
}

const decodeValue = (result: Required<HarmonyHttpResult>, responseType?: ResponseType) => {
  const kind = responseType ?? 'text'
  if (kind === 'arraybuffer' || kind === 'blob' || kind === 'stream') {
    const bytes = decodeBytes(result)
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    if (kind === 'blob') {
      return new Blob([copy])
    }
    return copy
  }
  const text = bodyText(result)
  if (kind === 'json') {
    if (!text.trim()) {
      return {}
    }
    try {
      return JSON.parse(text) as unknown
    } catch {
      return {}
    }
  }
  if (!text) {
    return text
  }
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

const requestIdOf = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`

const postBody = (data: unknown, options?: HttpClientOptions) => {
  if (typeof data === 'string') {
    return data
  }
  if (data == null) {
    return ''
  }
  if (options?.requestBodyType === 'raw' || typeof data === 'object') {
    return JSON.stringify(data)
  }
  return String(data)
}

const ensureRawJsonType = (headers: HttpClientOptions['headers']): HttpClientOptions['headers'] => {
  if (!headers) {
    return { 'Content-Type': 'application/json' }
  }
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    let found = false
    headers.forEach((_value, key) => {
      if (key.toLowerCase() === 'content-type') {
        found = true
      }
    })
    if (!found) {
      headers.set('Content-Type', 'application/json')
    }
    return headers
  }
  const record = { ...(headers as Record<string, string>) }
  const found = Object.keys(record).some((key) => key.toLowerCase() === 'content-type')
  if (!found) {
    record['Content-Type'] = 'application/json'
  }
  return record
}

/** Cross-origin netdisk calls. Same-origin app traffic stays on fetch. */
export class HarmonyHttpClient implements IHttpClient {
  private readonly fallback = new HttpClient()

  get = async (url: string, options?: HttpClientOptions) => {
    if (!options?.requireCORSProxy) {
      return this.fallback.get(url, options)
    }
    const result = await this.transfer('GET', url, '', options)
    assertOk(result)
    return decodeValue(result, options.responseType)
  }

  post = async (url: string, data: unknown, options?: HttpClientOptions) => {
    if (!options?.requireCORSProxy) {
      return this.fallback.post(url, data, options)
    }
    const headers =
      options.requestBodyType === 'raw' || (data != null && typeof data === 'object' && typeof data !== 'string')
        ? ensureRawJsonType(options.headers)
        : options.headers
    const result = await this.transfer('POST', url, postBody(data, options), { ...options, headers })
    assertOk(result)
    return decodeValue(result, options.responseType)
  }

  getRange = async (
    url: string,
    range: HttpByteRange,
    options?: HttpClientOptions,
  ): Promise<HttpRangeResult> => {
    if (!options?.requireCORSProxy) {
      return this.fallback.getRange(url, range, options)
    }
    if (!Number.isInteger(range.start) || !Number.isInteger(range.end) || range.start < 0 || range.end < range.start) {
      throw new RangeError(`Invalid byte range: ${range.start}-${range.end}`)
    }
    if (range.end === range.start) {
      return { data: new Uint8Array(0), status: 200, partial: true }
    }
    const result = await this.transfer('GET', url, '', options, range)
    assertOk(result)
    const headers = asHeaderRecord(result.headers)
    const partial = result.status === 206
    const totalSize = partial ? parseContentRange(headerValue(headers, 'content-range'))?.totalSize : undefined
    return {
      data: result.storedBytes > 0 ? new Uint8Array(0) : decodeBytes(result),
      status: result.status,
      partial,
      totalSize,
      ...(result.storedBytes > 0 ? { storedBytes: result.storedBytes } : {}),
    }
  }

  getConfig = async <T>(urls: string[], defaultValue: T, responseType?: ResponseType): Promise<T> =>
    this.fallback.getConfig(urls, defaultValue, responseType)

  private transfer = async (
    method: 'GET' | 'POST',
    url: string,
    body: string,
    options: HttpClientOptions | undefined,
    range?: HttpByteRange,
  ) => {
    const requestId = requestIdOf()
    const signal = options?.abortController?.signal
    const abort = () => {
      void callHarmony('httpAbort', { requestId }).catch(() => undefined)
    }
    if (signal?.aborted) {
      throw abortError()
    }
    signal?.addEventListener('abort', abort, { once: true })
    try {
      let current = url
      let previous = url
      let verb = method
      let payload = body
      const seen = new Set<string>()
      for (let followed = 0; ; followed += 1) {
        if (signal?.aborted) {
          throw abortError()
        }
        seen.add(current)
        const rangeHeader = range ? `bytes=${range.start}-${range.end - 1}` : undefined
        const headers = headersForRedirectHop(options?.headers, previous, current, rangeHeader)
        const result = readResult(
          await callHarmony<HarmonyHttpResult>('httpRequest', {
            requestId,
            url: current,
            httpMethod: verb,
            headers: JSON.stringify(headers),
            data: verb === 'POST' ? payload : '',
            responseType: options?.responseType ?? (range ? 'arraybuffer' : 'text'),
            path: options?.appendPath?.trim() ?? '',
            rangeStart: range?.start ?? 0,
            timeout: options?.timeout ?? 0,
          } satisfies HarmonyHttpCall),
        )
        const next = redirectTarget(result.status, asHeaderRecord(result.headers), current)
        if (!next || seen.has(next) || followed >= MAX_REDIRECTS) {
          return result
        }
        previous = current
        current = next
        if (result.status !== 307 && result.status !== 308) {
          verb = 'GET'
          payload = ''
        }
      }
    } catch (error) {
      if (signal?.aborted || isAbortMessage(error)) {
        throw abortError()
      }
      throw error
    } finally {
      signal?.removeEventListener('abort', abort)
    }
  }
}
