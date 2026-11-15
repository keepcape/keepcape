import { CapacitorHttp, type HttpResponse } from '@capacitor/core'
import { FileTransfer } from '@capacitor/file-transfer'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { KeepcapeCapacitor } from 'keepcape-plugin'
import { HttpClient } from '@foxycape/core/kernal/network/HttpClient'
import type {
  HttpClientOptions,
  IHttpClient,
  ResponseType,
} from '@foxycape/core/kernal/network/IHttpClient'
import { parseContentRange } from '@foxycape/core/kernal/network/contentRange'
import { headersForRedirectHop, redirectTarget } from '@/network/httpRedirect'

const MAX_REDIRECTS = 5

export class HttpClientProxy implements IHttpClient {
  private readonly fallback = new HttpClient()

  async get(url: string, options?: HttpClientOptions): Promise<unknown> {
    if (!options?.requireCORSProxy) {
      return this.fallback.get(url, options)
    }
    const seen = new Set<string>()
    let current = url
    let previous = url
    for (let followed = 0; ; followed += 1) {
      seen.add(current)
      const response = await capacitorRequest(() =>
        CapacitorHttp.get({
          url: current,
          headers: headersForRedirectHop(options.headers, previous, current),
          params: current === url ? options.params : undefined,
          responseType: capacitorResponseType(options.responseType),
          disableRedirects: true,
        }),
      )
      const next = redirectTarget(response.status, response.headers, current)
      if (!next || seen.has(next) || followed >= MAX_REDIRECTS) {
        assertHttpOk(response.status, response.data)
        return decodeCapacitorBody(response.data, options.responseType)
      }
      previous = current
      current = next
    }
  }

  async post(url: string, data: unknown, options?: HttpClientOptions): Promise<unknown> {
    if (!options?.requireCORSProxy) {
      return this.fallback.post(url, data, options)
    }
    const response = await capacitorRequest(() =>
      CapacitorHttp.post({
        url,
        headers: options.headers,
        params: options.params,
        data,
        responseType: capacitorResponseType(options.responseType),
      }),
    )
    assertHttpOk(response.status, response.data)
    return decodeCapacitorBody(response.data, options.responseType)
  }

  async getRange(url: string, range: ByteRange, options?: HttpClientOptions): Promise<RangeResult> {
    if (!options?.requireCORSProxy) {
      return rangeClient(this.fallback).getRange(url, range, options)
    }
    if (!Number.isInteger(range.start) || !Number.isInteger(range.end) || range.start < 0 || range.end < range.start) {
      throw new RangeError(`Invalid byte range: ${range.start}-${range.end}`)
    }
    if (options?.downloadProgressCallback) {
      const streamed = await this.readRangeWithFileTransfer(url, range, options).catch((error: unknown) => {
        if (isAbortError(error)) {
          throw error
        }
        return undefined
      })
      if (streamed) {
        return streamed
      }
    }
    return this.readRangeBuffered(url, range, options)
  }

  private readRangeBuffered = async (
    url: string,
    range: ByteRange,
    options: HttpClientOptions,
  ): Promise<RangeResult> => {
    const rangeHeader = `bytes=${range.start}-${range.end - 1}`
    const seen = new Set<string>()
    let current = url
    let previous = url
    for (let followed = 0; ; followed += 1) {
      seen.add(current)
      const response = await capacitorRequest(() =>
        CapacitorHttp.get({
          url: current,
          headers: headersForRedirectHop(options.headers, previous, current, rangeHeader),
          responseType: 'arraybuffer',
          disableRedirects: true,
        }),
      )
      const next = redirectTarget(response.status, response.headers, current)
      if (next && !seen.has(next) && followed < MAX_REDIRECTS) {
        previous = current
        current = next
        continue
      }
      if (response.status !== 206) {
        assertHttpOk(response.status, response.data)
      }
      const data = toUint8Array(decodeCapacitorBody(response.data, 'arraybuffer'))
      const contentRange = parseContentRange(headerValue(response.headers, 'content-range'))
      const partial = response.status === 206
      return {
        data,
        status: response.status,
        totalSize: partial ? contentRange?.totalSize : undefined,
        partial,
      }
    }
  }

  /** Walk 302 with HEAD, then download the final hop while reporting bytes. */
  private readRangeWithFileTransfer = async (
    url: string,
    range: ByteRange,
    options: HttpClientOptions,
  ): Promise<RangeResult | undefined> => {
    if (options.abortController?.signal.aborted) {
      throw abortError()
    }
    const fileTotal = storedByteLength(options.contentLength)
    if (!fileTotal) {
      return undefined
    }
    const located = await this.followHead(url, range, options)
    if (!located) {
      return undefined
    }
    const requested = range.end - range.start
    const expected = Math.min(requested, fileTotal - range.start)
    if (expected <= 0) {
      return undefined
    }
    const relative = `range-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const path = (await Filesystem.getUri({ path: relative, directory: Directory.Cache })).uri
    let listener: { remove: () => Promise<void> } | undefined
    try {
      listener = await FileTransfer.addListener('progress', (progress) => {
        if (progress.url !== located.url && progress.url !== url) {
          return
        }
        options.downloadProgressCallback?.(fileTotal, range.start + progress.bytes, false)
      })
      await FileTransfer.downloadFile({
        url: located.url,
        path,
        method: 'GET',
        params: {},
        headers: located.headers,
        readTimeout: 600000,
        connectTimeout: 600000,
        progress: true,
      })
      if (options.abortController?.signal.aborted) {
        throw abortError()
      }
      const length = (await Filesystem.stat({ path: relative, directory: Directory.Cache })).size
      const destination = options.appendPath?.trim()
      if (destination && length > 4096) {
        if (length > requested) {
          await Filesystem.deleteFile({ path: destination }).catch(() => undefined)
          const appended = await KeepcapeCapacitor.appendFile({ source: path, destination })
          if (appended.bytes !== length) {
            return undefined
          }
          return { data: new Uint8Array(0), status: 200, partial: false, storedBytes: appended.bytes }
        }
        if (length === expected) {
          const appended = await KeepcapeCapacitor.appendFile({ source: path, destination })
          if (appended.bytes !== expected) {
            return undefined
          }
          return {
            data: new Uint8Array(0),
            status: 206,
            partial: true,
            totalSize: fileTotal,
            storedBytes: appended.bytes,
          }
        }
        return undefined
      }
      const read = await Filesystem.readFile({ path: relative, directory: Directory.Cache })
      const data = await bytesFromRead(read.data)
      if (data.byteLength > requested) {
        return { data, status: 200, partial: false }
      }
      if (data.byteLength === expected) {
        return { data, status: 206, partial: true, totalSize: fileTotal }
      }
      return undefined
    } finally {
      await listener?.remove()
      await Filesystem.deleteFile({ path: relative, directory: Directory.Cache }).catch(() => undefined)
    }
  }

  private followHead = async (
    url: string,
    range: ByteRange,
    options: HttpClientOptions,
  ): Promise<{ url: string; status: number; totalSize: number; headers: Record<string, string> } | undefined> => {
    const rangeHeader = `bytes=${range.start}-${range.end - 1}`
    const seen = new Set<string>()
    let current = url
    let previous = url
    for (let followed = 0; ; followed += 1) {
      seen.add(current)
      let response: HttpResponse
      try {
        response = await capacitorRequest(() =>
          CapacitorHttp.request({
            url: current,
            method: 'HEAD',
            headers: headersForRedirectHop(options.headers, previous, current, rangeHeader),
            disableRedirects: true,
            responseType: 'text',
          }),
        )
      } catch {
        return undefined
      }
      const next = redirectTarget(response.status, response.headers, current)
      if (next && !seen.has(next) && followed < MAX_REDIRECTS) {
        previous = current
        current = next
        continue
      }
      if (response.status !== 200 && response.status !== 206) {
        return undefined
      }
      const contentRange = parseContentRange(headerValue(response.headers, 'content-range'))
      return {
        url: current,
        status: response.status,
        totalSize: contentRange?.totalSize ?? 0,
        headers: headersForRedirectHop(options.headers, previous, current, rangeHeader),
      }
    }
  }

  async getConfig<T>(urls: string[], defaultValue: T, responseType?: ResponseType): Promise<T> {
    return this.fallback.getConfig(urls, defaultValue, responseType)
  }
}

type ByteRange = { start: number; end: number }
type RangeResult = {
  data: Uint8Array
  status: number
  totalSize?: number
  partial: boolean
  storedBytes?: number
}

const rangeClient = (client: HttpClient) =>
  client as HttpClient & {
    getRange(url: string, range: ByteRange, options?: HttpClientOptions): Promise<RangeResult>
  }

const capacitorResponseType = (responseType?: ResponseType) => {
  if (responseType === 'stream') {
    return 'arraybuffer' as const
  }
  if (
    responseType === 'arraybuffer' ||
    responseType === 'blob' ||
    responseType === 'json' ||
    responseType === 'text'
  ) {
    return responseType
  }
  return undefined
}

const decodeCapacitorBody = (data: unknown, responseType?: ResponseType) => {
  if (responseType !== 'arraybuffer' && responseType !== 'blob' && responseType !== 'stream') {
    return data
  }
  const bytes = toBinary(data)
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  if (responseType === 'blob') {
    return new Blob([copy])
  }
  return copy
}

const toBinary = (data: unknown): Uint8Array => {
  if (data instanceof Uint8Array) {
    return data
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data)
  }
  if (typeof data === 'string' && data) {
    return base64ToBytes(data)
  }
  return new Uint8Array()
}

const base64ToBytes = (value: string) => {
  const binary = atob(value.replace(/\s/g, ''))
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

const toUint8Array = (data: unknown): Uint8Array => toBinary(data)

const bytesFromRead = async (data: string | Blob) => {
  if (typeof data === 'string') {
    return base64ToBytes(data)
  }
  return new Uint8Array(await data.arrayBuffer())
}

const storedByteLength = (value: number | undefined) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0

const abortError = () => {
  const error = new Error('The operation was aborted.')
  error.name = 'AbortError'
  return error
}

const isAbortError = (error: unknown) =>
  Boolean(error && typeof error === 'object' && 'name' in error && error.name === 'AbortError')

const headerValue = (headers: Record<string, string> | undefined, name: string) => {
  if (!headers) {
    return ''
  }
  const found = Object.entries(headers).find(([key]) => key.toLowerCase() === name)
  return found?.[1] ?? ''
}

const capacitorRequest = async (run: () => Promise<HttpResponse>) => {
  try {
    return await run()
  } catch (error) {
    const status =
      error && typeof error === 'object' && 'status' in error ? Number(error.status) : Number.NaN
    if (Number.isInteger(status) && (status < 200 || status >= 300)) {
      const data = 'data' in error ? error.data : undefined
      assertHttpOk(status, data)
    }
    throw error
  }
}

const assertHttpOk = (status: number, data: unknown) => {
  if (status >= 200 && status < 300) {
    return
  }
  const detail =
    data == null || data === '' ? '' : typeof data === 'string' ? data : JSON.stringify(data)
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
