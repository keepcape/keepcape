import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { HttpClient } from '@foxycape/core/kernal/network/HttpClient'
import type {
  HttpByteRange,
  HttpClientOptions,
  HttpRangeResult,
  IHttpClient,
  ResponseType,
} from '@foxycape/core/kernal/network/IHttpClient'

type HeaderRecord = Record<string, string>

type InvokeOptions = {
  headers?: HeaderRecord
  responseType?: ResponseType
  requestBodyType?: HttpClientOptions['requestBodyType']
  contentLength?: number
  reportProgress?: boolean
  timeout?: number
}

type ProgressPayload = {
  url: string
  contentLength: number
  receivedLength: number
  done: boolean
}

type RangeMeta = {
  status: number
  partial: boolean
  totalSize?: number
}

const headerRecord = (headers: HttpClientOptions['headers']): HeaderRecord | undefined => {
  if (!headers) {
    return undefined
  }
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    const record: HeaderRecord = {}
    headers.forEach((value, key) => {
      record[key] = value
    })
    return record
  }
  if (typeof headers !== 'object') {
    return undefined
  }
  const record: HeaderRecord = {}
  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
    if (value != null) {
      record[key] = String(value)
    }
  }
  return record
}

const invokeOptions = (options: HttpClientOptions | undefined, reportProgress: boolean): InvokeOptions => ({
  headers: headerRecord(options?.headers),
  responseType: options?.responseType,
  requestBodyType: options?.requestBodyType,
  contentLength: options?.contentLength,
  timeout: options?.timeout,
  ...(reportProgress ? { reportProgress: true } : {}),
})

const isBinary = (responseType: ResponseType | undefined) =>
  responseType === 'arraybuffer' || responseType === 'blob' || responseType === 'stream'

const postData = (data: unknown) => {
  if (typeof FormData !== 'undefined' && data instanceof FormData) {
    const record: Record<string, string> = {}
    data.forEach((value, key) => {
      record[key] = typeof value === 'string' ? value : ''
    })
    return record
  }
  return data ?? null
}

const throwHttpError = (error: unknown): never => {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('AbortError')) {
    const abort = new Error('The operation was aborted.')
    abort.name = 'AbortError'
    throw abort
  }
  throw error instanceof Error ? error : new Error(message)
}

export class TauriHttpClient implements IHttpClient {
  private readonly web = new HttpClient()
  private readonly downloadProgress = new Map<
    string,
    (contentLength: number, receivedLength: number, done: boolean) => void
  >()

  constructor() {
    void listen<ProgressPayload>('http-download-progress', (event) => {
      const callback = this.downloadProgress.get(event.payload.url)
      callback?.(event.payload.contentLength, event.payload.receivedLength, event.payload.done)
    })
  }

  private watchAbort = (url: string, options?: HttpClientOptions) => {
    const signal = options?.abortController?.signal
    if (!signal) {
      return
    }
    const abort = () => {
      void invoke('http_abort', { url })
    }
    if (signal.aborted) {
      abort()
      return
    }
    signal.addEventListener('abort', abort, { once: true })
  }

  get = async (url: string, options?: HttpClientOptions) => {
    if (!options?.requireCORSProxy) {
      return await this.web.get(url, options)
    }
    const reportProgress = Boolean(options.downloadProgressCallback) && isBinary(options.responseType)
    if (options.downloadProgressCallback) {
      this.downloadProgress.set(url, options.downloadProgressCallback)
    }
    this.watchAbort(url, options)
    try {
      const payload = invokeOptions(options, reportProgress)
      if (isBinary(options.responseType)) {
        const bytes = await invoke<ArrayBuffer>('http_get_bytes', { url, options: payload })
        if (options.responseType === 'arraybuffer') {
          return bytes
        }
        return new Blob([bytes])
      }
      return await invoke('http_get_value', { url, options: payload })
    } catch (error) {
      throwHttpError(error)
    } finally {
      this.downloadProgress.delete(url)
    }
  }

  post = async (url: string, data: unknown, options?: HttpClientOptions) => {
    if (!options?.requireCORSProxy) {
      return await this.web.post(url, data, options)
    }
    if (options.downloadProgressCallback) {
      this.downloadProgress.set(url, options.downloadProgressCallback)
    }
    this.watchAbort(url, options)
    try {
      const payload = invokeOptions(options, false)
      const body = postData(data)
      if (isBinary(options.responseType)) {
        const bytes = await invoke<ArrayBuffer>('http_post_bytes', { url, data: body, options: payload })
        if (options.responseType === 'arraybuffer') {
          return bytes
        }
        return new Blob([bytes])
      }
      return await invoke('http_post_value', { url, data: body, options: payload })
    } catch (error) {
      throwHttpError(error)
    } finally {
      this.downloadProgress.delete(url)
    }
  }

  getRange = async (
    url: string,
    range: HttpByteRange,
    options?: HttpClientOptions,
  ): Promise<HttpRangeResult> => {
    if (!options?.requireCORSProxy) {
      return await this.web.getRange(url, range, options)
    }
    const reportProgress = Boolean(options.downloadProgressCallback)
    if (options.downloadProgressCallback) {
      this.downloadProgress.set(url, options.downloadProgressCallback)
    }
    this.watchAbort(url, options)
    const id = crypto.randomUUID()
    try {
      const bytes = await invoke<ArrayBuffer>('http_get_range', {
        id,
        url,
        start: range.start,
        end: range.end,
        options: invokeOptions(options, reportProgress),
      })
      const meta = await invoke<RangeMeta | null>('take_http_range_meta', { id })
      return {
        data: new Uint8Array(bytes),
        status: meta?.status ?? 200,
        partial: Boolean(meta?.partial),
        totalSize: typeof meta?.totalSize === 'number' ? meta.totalSize : undefined,
      }
    } catch (error) {
      throwHttpError(error)
    } finally {
      this.downloadProgress.delete(url)
    }
  }

  getConfig = async <T>(urls: string[], defaultValue: T, responseType?: ResponseType): Promise<T> => {
    if (!urls || urls.length === 0) {
      return {} as T
    }
    const kind = responseType ?? 'json'
    const datas: unknown[] = []
    let dataIsArray = false
    for (const url of urls) {
      try {
        const data = await this.get(url, { responseType: kind })
        if (data) {
          if (!dataIsArray) {
            dataIsArray = Array.isArray(data)
          }
          datas.push(data)
        }
      } catch (error) {
        console.log(error)
      }
    }
    if (datas.length === 0) {
      return defaultValue
    }
    if (defaultValue) {
      return Object.assign(defaultValue as object, ...datas) as T
    }
    if (dataIsArray) {
      return Object.assign([], ...datas) as T
    }
    return Object.assign({}, ...datas) as T
  }
}
