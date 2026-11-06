import { loadZip } from '@/zip/loadZip'
import { computeResizeSize } from './computeResizeSize'
import type { IImage, ImageBinary, ImageSize, ImageSource, ImageZipEntry, ResizeImageOptions } from './IImage'

type WebImageBitmapSource = ImageBitmap | Blob | ImageData | OffscreenCanvas | VideoFrame | string

/**
 * Web implementation of {@link IImage}.
 * Intended to run inside the global worker (OffscreenCanvas).
 */
export class WebImage implements IImage {
  async resizeImage(
    image: ImageSource,
    targetWidth: number,
    targetHeight: number,
    options?: ResizeImageOptions,
  ): Promise<Blob> {
    const source = await this.toBlobOrUrl(image)
    let bitmap: ImageBitmap | undefined
    try {
      bitmap = await this.getImageBitmap(source)
      const { width, height } = computeResizeSize(
        bitmap.width,
        bitmap.height,
        targetWidth,
        targetHeight,
        options?.meetMinSide,
      )
      const outputType = options?.mimetype ?? 'image/jpeg'
      const outputQuality = options?.quality ?? 0.9
      const offscreenCanvas = new OffscreenCanvas(width, height)
      const context = offscreenCanvas.getContext('2d')
      if (!context) {
        throw new Error('Failed to get canvas context')
      }
      context.drawImage(bitmap, 0, 0, width, height)
      return await this.canvasToBlob(offscreenCanvas, { type: outputType, quality: outputQuality })
    } finally {
      bitmap?.close()
    }
  }

  async getImageSize(image: ImageSource): Promise<ImageSize> {
    const source = await this.toBlobOrUrl(image)
    let bitmap: ImageBitmap | undefined
    try {
      bitmap = await this.getImageBitmap(source)
      return { width: bitmap.width, height: bitmap.height }
    } finally {
      bitmap?.close()
    }
  }

  async compressImage(data: ImageBinary, quality?: number): Promise<Blob> {
    const blob = await this.toBlob(data)
    try {
      const mimeType = blob.type
      const isJPEG = mimeType === 'image/jpeg' || mimeType === 'image/jpg'
      const isPNG = mimeType === 'image/png'

      if (isJPEG) {
        const { decode: jpgDecode, encode: jpgEncode } = await import('@jsquash/jpeg')
        const compressionQuality = quality ? quality * 100 : 80
        const decodedData = await jpgDecode(await blob.arrayBuffer())
        const compressedData = await jpgEncode(decodedData, { quality: compressionQuality })
        return new Blob([compressedData], { type: 'image/jpeg' })
      }
      if (isPNG) {
        return await this.compressPngWithUpng(blob, quality)
      }

      console.warn('ImageCompressor: Unsupported image type:', mimeType)
      return blob
    } catch (error) {
      console.error('ImageCompressor: Compression failed:', error)
      return blob
    }
  }

  async bitmapBgraToPng(width: number, height: number, data: Uint8Array): Promise<Blob> {
    const byteLength = width * height * 4
    if (data.length < byteLength) {
      throw new Error('Invalid bitmap data')
    }

    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('Failed to get canvas context')
    }

    const imageData = new ImageData(
      new Uint8ClampedArray(data.subarray(0, byteLength)),
      width,
      height,
    )
    context.putImageData(imageData, 0, 0)
    return this.canvasToBlob(canvas, { type: 'image/png' })
  }

  async packImagesToZip(files: ImageZipEntry[]): Promise<Blob> {
    if (!files.length) {
      throw new Error('No files to pack')
    }

    const { ZipWriter, BlobWriter, Uint8ArrayReader } = await loadZip()
    const blobWriter = new BlobWriter('application/zip')
    const writer = new ZipWriter(blobWriter)
    try {
      for (const { name, data } of files) {
        const bytes = new Uint8Array(await this.toArrayBuffer(data))
        await writer.add(name, new Uint8ArrayReader(bytes), { level: 0 })
      }
      await writer.close()
    } catch (error) {
      try {
        await writer.close()
      } catch {
        // Already closed or failed while writing.
      }
      throw error
    }
    return blobWriter.getData()
  }

  private getImageBitmap = async (image: WebImageBitmapSource): Promise<ImageBitmap> => {
    if (typeof image === 'string') {
      const response = await fetch(image, { method: 'GET' })
      const blob = await response.blob()
      return createImageBitmap(blob)
    }
    return createImageBitmap(image)
  }

  private canvasToBlob = async (
    canvas: HTMLCanvasElement | OffscreenCanvas,
    options?: ImageEncodeOptions,
  ): Promise<Blob> => {
    const type = options?.type ?? 'image/png'
    const quality = options?.quality
    if (canvas instanceof OffscreenCanvas) {
      return canvas.convertToBlob({ type, quality })
    }
    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('canvas toBlob failed'))),
        type,
        quality,
      )
    })
  }

  private compressPngWithUpng = async (data: Blob, quality?: number): Promise<Blob> => {
    const { default: UPNG } = await import('upng-js')
    const buffer = await data.arrayBuffer()
    const image = UPNG.decode(buffer)
    const rgbaFrames = UPNG.toRGBA8(image)
    const rgba = rgbaFrames[0]
    if (!rgba) {
      throw new Error('Failed to decode PNG with UPNG')
    }

    // cnum: 0 = lossless, 2–256 = lossy palette color count
    const cnum =
      quality !== undefined
        ? quality >= 0.99
          ? 0
          : Math.max(2, Math.min(256, Math.round(quality * 256)))
        : 128

    const compressed = UPNG.encode([rgba], image.width, image.height, cnum)
    return new Blob([new Uint8Array(compressed)], { type: 'image/png' })
  }

  private toBlobOrUrl = async (image: ImageSource): Promise<Blob | string> => {
    if (typeof image === 'string') {
      return image
    }
    return this.toBlob(image)
  }

  private toBlob = async (data: ImageBinary): Promise<Blob> => {
    if (data instanceof Blob) {
      return data
    }
    return new Blob([await this.toArrayBuffer(data)])
  }

  private toArrayBuffer = async (data: ImageBinary): Promise<ArrayBuffer> => {
    if (data instanceof ArrayBuffer) {
      return data
    }
    if (data instanceof Uint8Array) {
      return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
    }
    return data.arrayBuffer()
  }
}
