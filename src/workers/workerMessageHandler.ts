import type { HashAlgorithm } from '@foxycape/core/kernal/crypto/ICrypto'
import { digestMany, digestStream } from '@/crypto/hash'
import { bitmapToOffscreenCanvas, convertToBlob } from '../image/canvas'
import type { ImageSource, ImageZipEntry, ResizeImageOptions } from '../image/IImage'
import { WebImage } from '../image/WebImage'
import { searchInText } from '../mediaTypes/html/search/searchInText'
import type { HashJob } from './IGlobalWorker'

type WorkerScope = {
  postMessage: (message: unknown, transfer?: Transferable[]) => void
  addEventListener: (type: 'message', listener: (e: MessageEvent) => void) => void
}

const workerSelf = self as unknown as WorkerScope
const image = new WebImage()

const postBlobTransfer = async (
  eventId: string,
  action: string,
  blob: Blob,
  fallbackMimetype?: string,
) => {
  const resultBuffer = await blob.arrayBuffer()
  workerSelf.postMessage(
    {
      eventId,
      action,
      state: 'SUCCESS',
      buffer: resultBuffer,
      mimetype: blob.type || fallbackMimetype || 'application/octet-stream',
    },
    [resultBuffer],
  )
}

const resolveHashData = (data: Record<string, unknown>): Blob | Uint8Array | ArrayBuffer => {
  const payload = data.data ?? data.buffer
  if (
    payload instanceof Blob ||
    payload instanceof Uint8Array ||
    payload instanceof ArrayBuffer
  ) {
    return payload
  }
  throw new Error('Unsupported hash data type')
}

const resolveImageSource = (data: Record<string, unknown>): ImageSource => {
  if (data.sourceType === 'buffer') {
    return new Blob([data.buffer as ArrayBuffer], {
      type: (data.imageMimetype as string) || 'application/octet-stream',
    })
  }
  if (data.sourceType === 'url') {
    return data.imageSource as string
  }
  return data.imageSource as ImageSource
}

/**
 * Entry point for handling messages received by the global worker.
 */
export const handleWorkerMessage = async (data: Record<string, unknown>) => {
  const eventId = data.eventId
  const action = data.action
  try {
    if (action === 'resizeImage') {
      const options = data.options as ResizeImageOptions | undefined
      const blob = await image.resizeImage(
        resolveImageSource(data),
        data.targetWidth as number,
        data.targetHeight as number,
        options,
      )
      return postBlobTransfer(String(eventId), String(action), blob, options?.mimetype)
    }
    if (action === 'compressImage') {
      const buffer = data.buffer as ArrayBuffer
      const mimetype = data.mimetype as string
      const quality = data.quality as number | undefined
      const imageSource = new Blob([buffer], { type: mimetype })
      const blob = await image.compressImage(imageSource, quality)
      return postBlobTransfer(String(eventId), String(action), blob, mimetype)
    }
    if (action === 'getImageSize') {
      const size = await image.getImageSize(resolveImageSource(data))
      return workerSelf.postMessage({
        eventId,
        action,
        state: 'SUCCESS',
        size,
      })
    }
    if (action === 'computeMd5') {
      const md5 = await digestStream(resolveHashData(data), 'MD5')
      return workerSelf.postMessage({
        eventId,
        action,
        state: 'SUCCESS',
        md5,
      })
    }
    if (action === 'computeFileHash') {
      // Preserve Shared.computeFileHash default (SHA-1); WebCrypto.digest defaults to SHA-256.
      const algorithm = (data.algorithm as HashAlgorithm | undefined) ?? 'SHA-1'
      const hash = await digestStream(resolveHashData(data), algorithm)
      return workerSelf.postMessage({
        eventId,
        action,
        state: 'SUCCESS',
        fileHash: hash,
      })
    }
    if (action === 'computeHashes') {
      const specs = Array.isArray(data.specs) ? (data.specs as HashJob[]) : []
      const hashes = await digestMany(resolveHashData(data), specs)
      return workerSelf.postMessage({
        eventId,
        action,
        state: 'SUCCESS',
        hashes,
      })
    }
    if (action === 'canvasToBlob') {
      const source = data.canvas
      const isBitmap = typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap
      const canvas = isBitmap
        ? bitmapToOffscreenCanvas(source)
        : (source as OffscreenCanvas)
      if (isBitmap) {
        source.close()
      }
      const blob = await convertToBlob(canvas, data.options as ImageEncodeOptions)
      return postBlobTransfer(
        String(eventId),
        String(action),
        blob,
        (data.options as ImageEncodeOptions | undefined)?.type,
      )
    }
    if (action === 'bitmapBgraToPng') {
      const width = data.width as number
      const height = data.height as number
      const pixelData = data.data as Uint8Array
      const blob = await image.bitmapBgraToPng(width, height, pixelData)
      return postBlobTransfer(String(eventId), String(action), blob, 'image/png')
    }
    if (action === 'packImagesToZip') {
      const files = (data.files as { name: string; buffer: ArrayBuffer }[]).map(
        ({ name, buffer }): ImageZipEntry => ({ name, data: buffer }),
      )
      const blob = await image.packImagesToZip(files)
      return postBlobTransfer(String(eventId), String(action), blob, 'application/zip')
    }
    if (action === 'search') {
      const searchedCount = Number(data.searchedCount ?? 0)
      const maxSearchCount = Number(data.maxSearchCount ?? 0)
      const items = searchInText(String(data.text ?? ''), {
        query: String(data.query ?? ''),
        caseSensitive: !!data.caseSensitive,
        matchDiacritics: !!data.matchDiacritics,
        entireWord: !!data.entireWord,
        maxCount: Math.max(0, maxSearchCount - searchedCount),
      })
      return workerSelf.postMessage({
        eventId,
        action,
        state: 'SUCCESS',
        items,
      })
    }
    return workerSelf.postMessage({ eventId, action, state: 'FAIL' })
  } catch (err) {
    return workerSelf.postMessage({
      eventId,
      state: 'ERROR',
      error: err instanceof Error ? err.toString() : String(err),
    })
  }
}
