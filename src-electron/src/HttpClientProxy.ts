import { HttpClient } from '@foxycape/core/kernal/network/HttpClient'
import {
  type HttpClientOptions,
  type IHttpClient,
  type ResponseType,
} from '@foxycape/core/kernal/network/IHttpClient'
import { ApiBridgeKeys } from './ApiBridgeKeys'

export class HttpClientProxy implements IHttpClient {
  private localApi: Electron.IpcRenderer
  private readonly defaultHttpClient: HttpClient
  constructor() {
    this.localApi = window.localApi
    this.defaultHttpClient = new HttpClient()
    this.localApi.on('downloadProgress', (_e: unknown, argv: any) => {
      const url = argv.url
      const downloadProgressCallback = this.downloadProgressCallbackMap.get(url)
      if (downloadProgressCallback) {
        downloadProgressCallback(argv.contentLength, argv.receivedLength, argv.done)
      }
    })
    this.localApi.on('uploadProgress', (_e: unknown, argv: any) => {
      const url = argv.url
      const uploadProgressCallback = this.uploadProgressCallbackMap.get(url)
      if (uploadProgressCallback) {
        uploadProgressCallback(argv.contentLength, argv.uploadLength, argv.done)
      }
    })
  }

  private downloadProgressCallbackMap = new Map<
    string,
    (contentLength: number, receivedLength: number, done: boolean) => void
  >()
  private uploadProgressCallbackMap = new Map<
    string,
    (contentLength: number, uploadLength: number, done: boolean) => void
  >()

  async abort(url: string): Promise<void> {
    try {
      return await this.localApi.invoke(ApiBridgeKeys.HttpAbortKey, url)
    } finally {
      this.downloadProgressCallbackMap.delete(url)
      this.uploadProgressCallbackMap.delete(url)
    }
  }

  async get(url: string, options?: HttpClientOptions): Promise<any> {
    if (!options?.requireCORSProxy) {
      return await this.defaultHttpClient.get(url, options)
    }
    if (options?.downloadProgressCallback) {
      this.downloadProgressCallbackMap.set(url, options.downloadProgressCallback)
      options.downloadProgressCallback = undefined
      ;(options as any).downloadProgressCallback = true
    }
    if (options?.uploadProgressCallback) {
      this.uploadProgressCallbackMap.set(url, options.uploadProgressCallback)
      options.uploadProgressCallback = undefined
      ;(options as any).uploadProgressCallback = true
    }
    if (options?.abortController) {
      const abortController = options.abortController
      abortController.signal.addEventListener('abort', async () => {
        await this.abort(url)
      })
      ;(options as any).abortController = true
    }
    try {
      return await this.localApi.invoke(ApiBridgeKeys.HttpGetKey, url, options)
    } finally {
      this.downloadProgressCallbackMap.delete(url)
      this.uploadProgressCallbackMap.delete(url)
    }
  }

  async post(url: string, data: any | FormData, options?: HttpClientOptions): Promise<any> {
    if (!options?.requireCORSProxy) {
      return await this.defaultHttpClient.post(url, data, options)
    }
    if (options?.downloadProgressCallback) {
      this.downloadProgressCallbackMap.set(url, options.downloadProgressCallback)
      options.downloadProgressCallback = undefined
    }
    if (options?.uploadProgressCallback) {
      this.uploadProgressCallbackMap.set(url, options.uploadProgressCallback)
      options.uploadProgressCallback = undefined
    }
    if (options?.abortController) {
      const abortController = options.abortController
      abortController.signal.addEventListener('abort', async () => {
        await this.abort(url)
      })
      ;(options as { abortController?: unknown }).abortController = true
    }
    try {
      if (data instanceof FormData) {
        data = Object.fromEntries(data)
      }
      return await this.localApi.invoke(ApiBridgeKeys.HttpPostKey, url, data, options)
    } finally {
      this.downloadProgressCallbackMap.delete(url)
      this.uploadProgressCallbackMap.delete(url)
    }
  }

  async getRange(url: string, range: ByteRange, options?: HttpClientOptions): Promise<RangeResult> {
    if (!options?.requireCORSProxy) {
      return rangeClient(this.defaultHttpClient).getRange(url, range, options)
    }
    if (options?.downloadProgressCallback) {
      this.downloadProgressCallbackMap.set(url, options.downloadProgressCallback)
      options.downloadProgressCallback = undefined
      ;(options as { downloadProgressCallback?: unknown }).downloadProgressCallback = true
    }
    if (options?.abortController) {
      const abortController = options.abortController
      abortController.signal.addEventListener('abort', async () => {
        await this.abort(url)
      })
      ;(options as { abortController?: unknown }).abortController = true
    }
    try {
      const result = await this.localApi.invoke(ApiBridgeKeys.HttpGetRangeKey, url, range, options)
      return {
        data: toUint8Array(result?.data),
        status: Number(result?.status) || 200,
        totalSize: typeof result?.totalSize === 'number' ? result.totalSize : undefined,
        partial: Boolean(result?.partial),
      }
    } finally {
      this.downloadProgressCallbackMap.delete(url)
    }
  }

  async getConfig<T>(urls: string[], defaultValue: T, responseType?: ResponseType): Promise<T> {
    return await this.defaultHttpClient.getConfig(urls, defaultValue, responseType)
  }
}

type ByteRange = { start: number; end: number }
type RangeResult = { data: Uint8Array; status: number; totalSize?: number; partial: boolean }

const rangeClient = (client: HttpClient) =>
  client as HttpClient & {
    getRange(url: string, range: ByteRange, options?: HttpClientOptions): Promise<RangeResult>
  }

const toUint8Array = (data: unknown): Uint8Array => {
  if (data instanceof Uint8Array) {
    return data
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data)
  }
  if (data && typeof data === 'object' && 'data' in data && Array.isArray((data as { data: unknown }).data)) {
    return Uint8Array.from((data as { data: number[] }).data)
  }
  return new Uint8Array()
}
