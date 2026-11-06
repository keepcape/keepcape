import { CapacitorHttp, type HttpResponse } from '@capacitor/core'
import { HttpClient } from '@foxycape/core/kernal/network/HttpClient'
import type {
  HttpClientOptions,
  IHttpClient,
  ResponseType,
} from '@foxycape/core/kernal/network/IHttpClient'
import { redirectTarget } from './httpRedirect'

const MAX_REDIRECTS = 5

export class HttpClientProxy implements IHttpClient {
  private readonly fallback = new HttpClient()

  async get(url: string, options?: HttpClientOptions): Promise<unknown> {
    if (!options?.requireCORSProxy) {
      return this.fallback.get(url, options)
    }
    const seen = new Set<string>()
    let current = url
    for (let followed = 0; ; followed += 1) {
      seen.add(current)
      const response: HttpResponse = await CapacitorHttp.get({
        url: current,
        headers: options.headers,
        params: current === url ? options.params : undefined,
        responseType: capacitorResponseType(options.responseType),
      })
      const next = redirectTarget(response.status, response.headers, current)
      if (!next || seen.has(next) || followed >= MAX_REDIRECTS) {
        return decodeCapacitorBody(response.data, options.responseType)
      }
      current = next
    }
  }

  async post(url: string, data: unknown, options?: HttpClientOptions): Promise<unknown> {
    if (!options?.requireCORSProxy) {
      return this.fallback.post(url, data, options)
    }
    const response: HttpResponse = await CapacitorHttp.post({
      url,
      headers: options.headers,
      params: options.params,
      data,
      responseType: capacitorResponseType(options.responseType),
    })
    return decodeCapacitorBody(response.data, options.responseType)
  }

  async getRange(url: string, range: ByteRange, options?: HttpClientOptions): Promise<RangeResult> {
    if (!options?.requireCORSProxy) {
      return rangeClient(this.fallback).getRange(url, range, options)
    }
    const data = await this.get(url, { ...options, responseType: 'arraybuffer' })
    return { data: toUint8Array(data), status: 200, partial: false }
  }

  async getConfig<T>(urls: string[], defaultValue: T, responseType?: ResponseType): Promise<T> {
    return this.fallback.getConfig(urls, defaultValue, responseType)
  }
}

type ByteRange = { start: number; end: number }
type RangeResult = { data: Uint8Array; status: number; totalSize?: number; partial: boolean }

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
