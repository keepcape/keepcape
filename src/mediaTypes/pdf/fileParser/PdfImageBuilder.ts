import type { PDFPageProxy } from '@foxycape/core/pdfjs/types/src/display/api'
import { bitmapToOffscreenCanvas, convertToBlob } from '@/image/canvas'

export type PdfCoverEncoder = (
  source: OffscreenCanvas | ImageBitmap,
  options?: { type?: string; quality?: number },
) => Promise<Blob>

const JPEG_ENCODE_OPTIONS = {
  type: 'image/jpeg',
  quality: 0.9,
} as const

const encodeCoverBitmap = (bitmap: ImageBitmap, encodeCover?: PdfCoverEncoder) => {
  if (encodeCover) {
    return encodeCover(bitmap, JPEG_ENCODE_OPTIONS)
  }
  const canvas = bitmapToOffscreenCanvas(bitmap)
  bitmap.close()
  return convertToBlob(canvas, JPEG_ENCODE_OPTIONS)
}

const renderPageToOffscreen = async (
  page: PDFPageProxy,
  viewport: ReturnType<PDFPageProxy['getViewport']>,
) => {
  const canvas = new OffscreenCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
  const context = canvas.getContext('2d')
  if (!context) {
    return undefined
  }
  await page.render({
    canvasContext: context as unknown as CanvasRenderingContext2D,
    viewport,
    annotationMode: 0,
  }).promise
  return canvas.transferToImageBitmap()
}

const renderPageToDomCanvas = async (
  page: PDFPageProxy,
  viewport: ReturnType<PDFPageProxy['getViewport']>,
) => {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) {
    return undefined
  }
  canvas.width = viewport.width
  canvas.height = viewport.height
  await page.render({
    canvasContext: context,
    viewport,
    annotationMode: 0,
  }).promise
  return createImageBitmap(canvas)
}

/**
 * Scale so both target sides are met (cover / meet-min-side, including upscale).
 * Portrait 250×250 → short side is width; landscape → short side is height.
 */
export const computePdfCoverScale = (
  pageWidth: number,
  pageHeight: number,
  maxWidth?: number,
  maxHeight?: number,
) => {
  const destWidth = maxWidth || 1200
  const destHeight = maxHeight || 250
  if (pageWidth <= 0 || pageHeight <= 0) {
    return 1
  }
  return Math.max(destWidth / pageWidth, destHeight / pageHeight)
}

export class PdfImageBuilder {
  static async build(
    page: PDFPageProxy,
    maxWidth?: number,
    maxHeight?: number,
    encodeCover?: PdfCoverEncoder,
  ) {
    const base = page.getViewport({ scale: 1 })
    const scale = computePdfCoverScale(base.width, base.height, maxWidth, maxHeight)
    const viewport = page.getViewport({ scale })
    const bitmap =
      (await renderPageToOffscreen(page, viewport).catch(() => undefined)) ??
      (await renderPageToDomCanvas(page, viewport))
    if (!bitmap) {
      return new Blob()
    }
    return encodeCoverBitmap(bitmap, encodeCover)
  }
}
