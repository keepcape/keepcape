import { getUuid } from '@foxycape/core/kernal/common/uuid'
import { toErrorMessage } from '@/lib/toErrorMessage'
import type { ImageBinary, ImageSize, ImageSource, ImageZipEntry, ResizeImageOptions } from '../image/IImage'
import type { HtmlSearchHit, HtmlWorkerSearchRequest } from '../mediaTypes/html/search/searchInText'
import type { HashJob, IGlobalWorker } from './IGlobalWorker'

type BlobTransferResponse = { buffer: ArrayBuffer; mimetype: string }

type PendingCallback = {
  resolve: (value: Record<string, unknown>) => void
  reject: (reason?: unknown) => void
}

const blobFromTransfer = (response: BlobTransferResponse) =>
  new Blob([response.buffer], { type: response.mimetype })

/**
 * Blob/File stays a reference so the worker can slice it.
 * An ArrayBuffer or a Uint8Array that owns its buffer is transferred, so the
 * bytes are not copied onto both threads. A view is copied first, because
 * transferring would detach the rest of the underlying buffer.
 */
const toHashMessage = (
  file: Blob | Uint8Array | ArrayBuffer,
): { data: Blob | Uint8Array | ArrayBuffer; transfer?: Transferable[] } => {
  if (file instanceof Blob) {
    return { data: file }
  }
  if (file instanceof Uint8Array) {
    const ownsBuffer = file.byteOffset === 0 && file.byteLength === file.buffer.byteLength
    const bytes = ownsBuffer ? file : file.slice()
    return { data: bytes, transfer: [bytes.buffer] }
  }
  return { data: file, transfer: [file] }
}

/**
 * Main-thread proxy for the global Web Worker.
 * Image work previously lived in WorkerImage; it now posts to the same worker/callback map.
 */
export class GlobalWorker implements IGlobalWorker {
  private readonly worker: Worker
  private callbacks = new Map<string, PendingCallback>()
  private isDisposed = false

  constructor(worker: Worker) {
    this.worker = worker
    this.bindEvents()
    this.worker.onerror = (e) => {
      console.error(this.constructor.name, 'worker onerror', e)
    }
    this.worker.onmessageerror = (e) => {
      console.error(this.constructor.name, 'worker onmessageerror', e)
    }
  }

  async dispose(): Promise<void> {
    if (this.isDisposed) {
      return
    }
    this.isDisposed = true
    this.callbacks.clear()
    this.unbindEvents()
    this.worker.terminate()
  }

  async resizeImage(
    image: ImageSource,
    targetWidth: number,
    targetHeight: number,
    options?: ResizeImageOptions,
  ): Promise<Blob> {
    this.checkDisposed()
    const eventId = getUuid(true)
    const payload: Record<string, unknown> = {
      eventId,
      action: 'resizeImage',
      targetWidth,
      targetHeight,
      options,
    }
    const transfer: Transferable[] = []
    await this.assignImageSource(payload, transfer, image, options?.mimetype)
    return this.requestBlob(eventId, payload, transfer)
  }

  async getImageSize(image: ImageSource): Promise<ImageSize> {
    this.checkDisposed()
    const eventId = getUuid(true)
    const payload: Record<string, unknown> = {
      eventId,
      action: 'getImageSize',
    }
    const transfer: Transferable[] = []
    await this.assignImageSource(payload, transfer, image)
    return this.request(eventId, payload, transfer, (data) => data.size as ImageSize)
  }

  async compressImage(data: ImageBinary, quality?: number): Promise<Blob> {
    this.checkDisposed()
    const { buffer, mime } = await this.toTransferableBinary(data)
    const eventId = getUuid(true)
    return this.requestBlob(
      eventId,
      { eventId, action: 'compressImage', buffer, mimetype: mime, quality },
      [buffer],
    )
  }

  async bitmapBgraToPng(width: number, height: number, data: Uint8Array): Promise<Blob> {
    this.checkDisposed()
    const byteLength = width * height * 4
    if (data.length < byteLength) {
      throw new Error('Invalid bitmap data')
    }

    const transferData = this.toTransferablePixelData(data, byteLength)
    const eventId = getUuid(true)
    return this.requestBlob(
      eventId,
      { eventId, action: 'bitmapBgraToPng', width, height, data: transferData },
      [transferData.buffer],
    )
  }

  async packImagesToZip(files: ImageZipEntry[]): Promise<Blob> {
    this.checkDisposed()
    if (!files.length) {
      throw new Error('No files to pack')
    }

    const payload = await Promise.all(
      files.map(async ({ name, data }) => {
        const { buffer } = await this.toTransferableBinary(data)
        return { name, buffer }
      }),
    )
    const transfer = payload.map((entry) => entry.buffer)
    const eventId = getUuid(true)
    return this.requestBlob(
      eventId,
      { eventId, action: 'packImagesToZip', files: payload },
      transfer,
    )
  }

  async computeMd5(file: Blob | Uint8Array | ArrayBuffer) {
    this.checkDisposed()
    const eventId = getUuid(true)
    const { data, transfer } = toHashMessage(file)
    return this.request(eventId, { eventId, action: 'computeMd5', data }, transfer, (response) =>
      String(response.md5),
    )
  }

  async computeFileHash(
    file: Blob | Uint8Array | ArrayBuffer,
    algorithm?: 'SHA-1' | 'SHA-256' | 'SHA-512',
  ) {
    this.checkDisposed()
    const eventId = getUuid(true)
    const { data, transfer } = toHashMessage(file)
    return this.request(
      eventId,
      { eventId, action: 'computeFileHash', data, algorithm },
      transfer,
      (response) => String(response.fileHash),
    )
  }

  async computeHashes(file: Blob | Uint8Array | ArrayBuffer, specs: readonly HashJob[]) {
    this.checkDisposed()
    const eventId = getUuid(true)
    const { data, transfer } = toHashMessage(file)
    return this.request(
      eventId,
      { eventId, action: 'computeHashes', data, specs },
      transfer,
      (response) => (Array.isArray(response.hashes) ? response.hashes.map(String) : []),
    )
  }

  async canvasToBlob(
    source: OffscreenCanvas | ImageBitmap,
    options?: { type?: string; quality?: number },
  ) {
    this.checkDisposed()
    const eventId = getUuid(true)
    return this.requestBlob(
      eventId,
      { eventId, action: 'canvasToBlob', canvas: source, options },
      [source],
    )
  }

  async search(request: HtmlWorkerSearchRequest): Promise<HtmlSearchHit[]> {
    this.checkDisposed()
    const eventId = getUuid(true)
    return this.request(
      eventId,
      {
        eventId,
        action: 'search',
        text: request.text,
        query: request.query,
        caseSensitive: request.caseSensitive,
        matchDiacritics: request.matchDiacritics,
        entireWord: request.entireWord,
        searchedCount: request.searchedCount,
        maxSearchCount: request.maxSearchCount,
      },
      undefined,
      (data) => (Array.isArray(data.items) ? (data.items as HtmlSearchHit[]) : []),
    )
  }

  private requestBlob(
    eventId: string,
    payload: Record<string, unknown>,
    transfer?: Transferable[],
  ): Promise<Blob> {
    return this.request(eventId, payload, transfer, (data) =>
      blobFromTransfer(data as unknown as BlobTransferResponse),
    )
  }

  private request = <T>(
    eventId: string,
    payload: Record<string, unknown>,
    transfer: Transferable[] | undefined,
    map: (data: Record<string, unknown>) => T,
  ): Promise<T> => {
    return new Promise<T>((resolve, reject) => {
      this.callbacks.set(eventId, {
        resolve: (data) => resolve(map(data)),
        reject,
      })
      this.worker.postMessage(payload, transfer?.length ? transfer : undefined)
    })
  }

  private assignImageSource = async (
    payload: Record<string, unknown>,
    transfer: Transferable[],
    image: ImageSource,
    fallbackMimetype?: string,
  ) => {
    if (typeof image === 'string') {
      payload.imageSource = image
      payload.sourceType = 'url'
      return
    }
    const { buffer, mime } = await this.toTransferableBinary(image, fallbackMimetype)
    payload.buffer = buffer
    payload.imageMimetype = mime
    payload.sourceType = 'buffer'
    transfer.push(buffer)
  }

  private toTransferableBinary = async (
    data: ImageBinary,
    fallbackMimetype?: string,
  ): Promise<{ buffer: ArrayBuffer; mime: string }> => {
    if (data instanceof Blob) {
      return {
        buffer: await data.arrayBuffer(),
        mime: data.type || fallbackMimetype || 'application/octet-stream',
      }
    }
    if (data instanceof Uint8Array) {
      const buffer =
        data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
          ? (data.buffer as ArrayBuffer).slice(0)
          : (data.slice().buffer as ArrayBuffer)
      return {
        buffer,
        mime: fallbackMimetype || 'application/octet-stream',
      }
    }
    return {
      buffer: data.slice(0),
      mime: fallbackMimetype || 'application/octet-stream',
    }
  }

  private toTransferablePixelData = (data: Uint8Array, byteLength: number): Uint8Array => {
    const needed = data.subarray(0, byteLength)
    if (needed.byteOffset === 0 && needed.byteLength === needed.buffer.byteLength) {
      return needed
    }
    return needed.slice()
  }

  private bindEvents = () => {
    this.worker.addEventListener('message', this.onMessage)
  }

  private unbindEvents = () => {
    this.worker.removeEventListener('message', this.onMessage)
  }

  private onMessage = (e: MessageEvent) => {
    const eventId = e.data?.eventId as string | undefined
    if (!eventId || !this.callbacks.has(eventId)) {
      return
    }
    const callback = this.callbacks.get(eventId)
    this.callbacks.delete(eventId)
    if (!callback) {
      return
    }
    if (e.data.state === 'SUCCESS') {
      callback.resolve(e.data)
    } else {
      callback.reject(new Error(toErrorMessage(e.data, 'Worker request failed')))
    }
  }

  private checkDisposed = () => {
    if (this.isDisposed) {
      throw new Error('GlobalWorker has been disposed')
    }
  }
}
