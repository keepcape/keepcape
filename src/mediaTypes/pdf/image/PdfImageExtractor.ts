import type { ExtractImageOptions, IDisposable, ILogger, ImageDescriptor } from '@foxycape/core/kernal'
import { yieldToMain } from '@foxycape/core/kernal/web/scheduler'
import { createEl } from '../dom'
import * as pdfjsLib from '@foxycape/core/pdfjs/legacy/build/pdf.mjs'
import { asAugmentedCanvasContext } from '../canvasContextHooks'
import { handleOnlyImages } from './pdfImageHandler'

export type PdfImagePageResolver = {
  get numberOfPages(): number
  getPage: (pageNumber: number) => Promise<pdfjsLib.PDFPageProxy | null>
  logger?: ILogger
}

/** Raw pixel buffer from pdf.js when OffscreenCanvas is unavailable. */
type PdfJsRawImageData = {
  width: number
  height: number
  kind: 1 | 2 | 3
  data: Uint8Array | Uint8ClampedArray
  bitmap?: ImageBitmap
}

/**
 * Modern pdf.js (OffscreenCanvas path) resolves images as bitmap wrappers:
 * `{ width, height, bitmap, data: null }` — often without `kind`.
 */
type PdfJsBitmapImageData = {
  width: number
  height: number
  bitmap: ImageBitmap
  data?: Uint8Array | Uint8ClampedArray | null
  kind?: number
}

type PdfJsImageObject = PdfJsRawImageData | PdfJsBitmapImageData | ImageBitmap

const isImageBitmap = (value: unknown): value is ImageBitmap =>
  typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap

const isPdfJsBitmapImageData = (value: unknown): value is PdfJsBitmapImageData => {
  if (typeof value !== 'object' || value == null) {
    return false
  }
  const record = value as Record<string, unknown>
  return (
    typeof record.width === 'number' &&
    typeof record.height === 'number' &&
    isImageBitmap(record.bitmap)
  )
}

const isPdfJsRawImageData = (value: unknown): value is PdfJsRawImageData => {
  if (typeof value !== 'object' || value == null) {
    return false
  }
  const record = value as Record<string, unknown>
  return (
    typeof record.width === 'number' &&
    typeof record.height === 'number' &&
    typeof record.kind === 'number' &&
    (record.data instanceof Uint8Array || record.data instanceof Uint8ClampedArray)
  )
}

const isPdfJsImageObject = (value: unknown): value is PdfJsImageObject => {
  return (
    isImageBitmap(value) || isPdfJsBitmapImageData(value) || isPdfJsRawImageData(value)
  )
}

type PdfObjectPool = {
  has: (objId: string) => boolean
  get: (objId: string) => unknown
  delete: (objId: string) => boolean
}

export const isClosedImageBitmap = (bitmap: { width: number; height: number }) =>
  bitmap.width <= 0 || bitmap.height <= 0

const bitmapOf = (value: PdfJsImageObject): ImageBitmap | null => {
  if (isImageBitmap(value)) {
    return value
  }
  if (isImageBitmap(value.bitmap)) {
    return value.bitmap
  }
  return null
}

/** Last segment of a pdf.js image id. It stays stable when the page is decoded again. */
export const imageObjectRef = (objId: string) => {
  const parts = objId.split('_')
  return parts[parts.length - 1] ?? ''
}

/** Read one pooled image. A closed bitmap is unusable, but stays until the page cache is reset. */
export const readUsablePooledImage = (
  pool: PdfObjectPool,
  objId: string,
): PdfJsImageObject | null => {
  if (!pool.has(objId)) {
    return null
  }
  let data: unknown
  try {
    data = pool.get(objId)
  } catch {
    return null
  }
  if (!isPdfJsImageObject(data)) {
    return null
  }
  const bitmap = bitmapOf(data)
  if (bitmap && isClosedImageBitmap(bitmap)) {
    return null
  }
  return data
}

type IterablePdfObjectPool = PdfObjectPool & Iterable<readonly unknown[]>

const usablePooledData = (data: unknown): PdfJsImageObject | null => {
  if (!isPdfJsImageObject(data)) {
    return null
  }
  const bitmap = bitmapOf(data)
  if (bitmap && isClosedImageBitmap(bitmap)) {
    return null
  }
  return data
}

/**
 * Exact object ids change after `page.cleanup()`. The trailing PDF ref does not,
 * so a later decode of the same image can still be found in the pool.
 */
export const findPooledImage = (pool: IterablePdfObjectPool, objId: string) => {
  const exact = readUsablePooledImage(pool, objId)
  if (exact) {
    return { data: exact, objId }
  }
  const ref = imageObjectRef(objId)
  if (!ref) {
    return null
  }
  const suffix = `_${ref}`
  for (const entry of pool) {
    const id = entry[0]
    if (typeof id !== 'string' || id === objId || (!id.endsWith(suffix) && id !== ref)) {
      continue
    }
    const data = usablePooledData(entry[1])
    if (data) {
      return { data, objId: id }
    }
  }
  return null
}

/** `PDFObjects.clear()` closes every bitmap again and throws if one is already closed. */
export const dropClosedPooledBitmaps = (pool: IterablePdfObjectPool) => {
  const closedIds: string[] = []
  for (const entry of pool) {
    const objId = entry[0]
    const data = entry[1]
    if (typeof objId !== 'string' || !isPdfJsImageObject(data)) {
      continue
    }
    const bitmap = bitmapOf(data)
    if (bitmap && isClosedImageBitmap(bitmap)) {
      closedIds.push(objId)
    }
  }
  for (const objId of closedIds) {
    try {
      pool.delete(objId)
    } catch {
      // The page may already have dropped this object.
    }
  }
}

/**
 * A cached operator list will wait forever for an object that was removed.
 * Reset the page cache first, and render again only when that reset succeeds.
 */
export const reloadPageForImage = async (
  page: { cleanup: (resetStats?: boolean) => boolean },
  dropClosed: () => void,
  render: () => Promise<void>,
) => {
  dropClosed()
  let reset = false
  try {
    reset = page.cleanup(false) === true
  } catch {
    return false
  }
  if (!reset) {
    return false
  }
  await render()
  return true
}

const cloneDescriptors = (items: ImageDescriptor[]): ImageDescriptor[] =>
  items.map((item) => structuredClone(item))

/** Longest edge kept for an in-viewer preview. Export still asks for the original. */
export const PDF_PREVIEW_MAX_EDGE = 2048

export type PdfImageDecodeOptions = {
  maxEdge?: number
  releasePage?: boolean
}

export class PdfImageExtractor implements IDisposable {
  private images: ImageDescriptor[] | undefined
  private pageImageMap = new Map<number, ImageDescriptor[]>()
  private readonly pageGetTails = new Map<number, Promise<unknown>>()

  constructor(private readonly resolver: PdfImagePageResolver) {}

  async getImages(
    options?: ExtractImageOptions,
    callback?: (url: string, images: ImageDescriptor[]) => void,
  ) {
    if (this.images) {
      return this.images
    }

    const currentImages: ImageDescriptor[] = []
    const minWidth = options?.minWidth ?? 0
    const minHeight = options?.minHeight ?? 0

    for (let pageNumber = 1; pageNumber <= this.resolver.numberOfPages; pageNumber++) {
      if (options?.aborted?.()) {
        break
      }

      let page: pdfjsLib.PDFPageProxy | null = null
      try {
        page = await this.resolver.getPage(pageNumber)
        if (!page) {
          continue
        }

        const currentPageImages = await this.getPageImages(page)
        if (currentPageImages.length > 0) {
          let filteredImages = cloneDescriptors(currentPageImages)
          if (minWidth > 0 || minHeight > 0) {
            filteredImages = filteredImages.filter(
              (x) => (x.width ?? 0) >= minWidth && (x.height ?? 0) >= minHeight,
            )
          }
          if (filteredImages.length > 0) {
            currentImages.push(...filteredImages)
            callback?.(pageNumber.toString(), filteredImages)
          }
        }
        await yieldToMain()
      } catch {
        // ignore per-page failures
      }
    }

    if (!options?.aborted?.()) {
      this.images = currentImages
    }
    return this.images ?? currentImages
  }

  async getPageImages(
    page: pdfjsLib.PDFPageProxy,
    imageMinWidth?: number,
    imageMinHeight?: number,
  ) {
    if (!page) {
      return []
    }

    const pageNumber = page.pageNumber
    const cached = this.pageImageMap.get(pageNumber)
    if (cached) {
      return cached
    }

    try {
      const pageWidth = page.view[2] ?? 0
      const pageHeight = page.view[3] ?? 0
      if (!pageWidth || !pageHeight) {
        return []
      }

      const widthHeightScale = pageWidth / pageHeight
      const renderSize = 1000
      const scale =
        widthHeightScale >= 1 ? renderSize / pageHeight : renderSize / pageWidth

      await this.renderPage(page, scale, imageMinWidth, imageMinHeight, (imageDescriptor) => {
        this.setPageImageDescriptor(pageNumber, imageDescriptor)
      })
      return this.pageImageMap.get(pageNumber) ?? []
    } catch {
      return []
    }
  }

  setPageImageDescriptor(pageNumber: number, imageDescriptor: ImageDescriptor) {
    const imageDescriptors = this.pageImageMap.get(pageNumber) ?? []
    if (imageDescriptors.findIndex((x) => x.imageUrl === imageDescriptor.imageUrl) < 0) {
      imageDescriptors.push(imageDescriptor)
    }
    this.pageImageMap.set(pageNumber, imageDescriptors)
  }

  getCachedPageImages(pageNumber: number): ImageDescriptor[] {
    return cloneDescriptors(this.pageImageMap.get(pageNumber) ?? [])
  }

  private renderPage = async (
    page: pdfjsLib.PDFPageProxy,
    scale: number,
    imageMinWidth?: number,
    imageMinHeight?: number,
    imageCallback?: (imageDescriptor: ImageDescriptor) => void,
  ) => {
    const viewport = page.getViewport({ scale })
    const canvas = createEl('canvas')
    const context = canvas.getContext('2d')
    if (!context) {
      return context
    }

    const pageWidth = page.view[2] ?? 0
    const pageHeight = page.view[3] ?? 0
    if (!pageWidth || !pageHeight) {
      return context
    }

    const canvasContext = asAugmentedCanvasContext(context)
    canvasContext.page = page.pageNumber
    handleOnlyImages(
      canvasContext,
      pageWidth,
      pageHeight,
      {
        handleDrawImage: true,
        imageCallback,
        imageMinWidth,
        imageMinHeight,
      },
      true,
    )
    canvas.height = viewport.height
    canvas.width = viewport.width

    try {
      await page.render({
        canvasContext: context,
        viewport,
        annotationMode: 0,
      }).promise
    } finally {
      canvas.width = 0
      canvas.height = 0
    }

    return context
  }

  /** Descriptors for one page. `releasePage` drops the decoded image data afterwards. */
  async loadPageImages(
    pageNumber: number,
    minWidth?: number,
    minHeight?: number,
    releasePage = false,
  ) {
    const page = await this.resolver.getPage(pageNumber)
    if (!page) {
      return []
    }
    try {
      return cloneDescriptors(await this.getPageImages(page, minWidth, minHeight))
    } finally {
      if (releasePage) {
        this.releasePage(page)
      }
    }
  }

  async getImage(
    pageNumber: number,
    objId: string,
    options?: PdfImageDecodeOptions,
  ): Promise<ImageBitmap | HTMLCanvasElement | null> {
    const previous = this.pageGetTails.get(pageNumber) ?? Promise.resolve()
    const run = previous
      .catch(() => undefined)
      .then(() => this.readPageImage(pageNumber, objId, options))
    this.pageGetTails.set(pageNumber, run)
    try {
      return await run
    } finally {
      if (this.pageGetTails.get(pageNumber) === run) {
        this.pageGetTails.delete(pageNumber)
      }
    }
  }

  private readPageImage = async (
    pageNumber: number,
    objId: string,
    options?: PdfImageDecodeOptions,
  ): Promise<ImageBitmap | HTMLCanvasElement | null> => {
    const page = await this.resolver.getPage(pageNumber)
    if (!page) {
      return null
    }

    try {
      let pooled = this.lookupPooledImage(page, objId)
      // Shared `g_` objects live in commonObjs. Page cleanup does not restore them,
      // and rendering again would wait on an object the worker will not resend.
      if (!pooled && !objId.startsWith('g_')) {
        try {
          const reloaded = await reloadPageForImage(
            page,
            () => dropClosedPooledBitmaps(page.objs),
            async () => {
              await this.renderPage(page, this.descriptorScale(page))
            },
          )
          if (reloaded) {
            pooled = this.lookupPooledImage(page, objId)
          }
        } catch (error) {
          this.resolver.logger?.warn?.('render image page error', error)
        }
      }
      if (!pooled) {
        return null
      }
      // Copy onto our own canvas. The page renderer still owns the pooled bitmap.
      return this.presentImage(pooled.data, options?.maxEdge)
    } finally {
      if (options?.releasePage) {
        this.releasePage(page)
      }
    }
  }

  private descriptorScale = (page: pdfjsLib.PDFPageProxy) => {
    const pageWidth = page.view[2] ?? 0
    const pageHeight = page.view[3] ?? 0
    if (!pageWidth || !pageHeight) {
      return 1
    }
    const widthHeightScale = pageWidth / pageHeight
    const renderSize = 1000
    return widthHeightScale >= 1 ? renderSize / pageHeight : renderSize / pageWidth
  }

  private releasePage = (page: pdfjsLib.PDFPageProxy) => {
    try {
      page.cleanup(false)
    } catch {
      // The page view may already have released this proxy.
    }
  }

  private presentImage = (imageData: PdfJsImageObject, maxEdge?: number) => {
    if (isImageBitmap(imageData)) {
      return this.createCanvasFromBitmap(imageData, maxEdge)
    }
    if (isPdfJsBitmapImageData(imageData)) {
      return this.createCanvasFromBitmap(imageData.bitmap, maxEdge)
    }
    if (isPdfJsRawImageData(imageData)) {
      if (imageData.bitmap) {
        return this.createCanvasFromBitmap(imageData.bitmap, maxEdge)
      }
      return this.fitCanvas(this.createCanvasFromImageData(imageData), maxEdge)
    }
    return null
  }

  /** `imageUrl` is the object id recorded while the visible page was drawn. */
  private lookupPooledImage = (page: pdfjsLib.PDFPageProxy, objId: string) => {
    if (typeof objId !== 'string' || !objId) {
      return null
    }
    const pool = objId.startsWith('g_') ? page.commonObjs : page.objs
    const found = findPooledImage(pool, objId)
    return found ? { data: found.data, pool, objId: found.objId } : null
  }

  async dispose(): Promise<void> {
    this.images?.splice(0)
    this.images = undefined
    this.pageImageMap.clear()
  }

  private readonly FULL_CHUNK_HEIGHT = 16

  private createCanvasFromBitmap(bitmap: ImageBitmap, maxEdge?: number) {
    const longest = Math.max(bitmap.width, bitmap.height, 1)
    const scale = maxEdge && maxEdge > 0 ? Math.min(1, maxEdge / longest) : 1
    const canvas = createEl('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    ctx?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas
  }

  private fitCanvas = (canvas: HTMLCanvasElement, maxEdge?: number) => {
    if (!maxEdge || maxEdge <= 0) {
      return canvas
    }
    const longest = Math.max(canvas.width, canvas.height)
    if (longest <= maxEdge) {
      return canvas
    }
    const scale = maxEdge / longest
    const fitted = createEl('canvas')
    fitted.width = Math.max(1, Math.round(canvas.width * scale))
    fitted.height = Math.max(1, Math.round(canvas.height * scale))
    fitted.getContext('2d')?.drawImage(canvas, 0, 0, fitted.width, fitted.height)
    canvas.width = 0
    canvas.height = 0
    return fitted
  }

  createCanvasFromImageData(imgData: PdfJsRawImageData) {
    const canvas = createEl('canvas')
    canvas.width = imgData.width
    canvas.height = imgData.height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return canvas
    }

    if (typeof ImageData !== 'undefined' && imgData instanceof ImageData) {
      ctx.putImageData(imgData, 0, 0)
      return canvas
    }

    const height = imgData.height
    const width = imgData.width
    const partialChunkHeight = height % this.FULL_CHUNK_HEIGHT
    const fullChunks = (height - partialChunkHeight) / this.FULL_CHUNK_HEIGHT
    const totalChunks = partialChunkHeight === 0 ? fullChunks : fullChunks + 1

    const chunkImgData = ctx.createImageData(width, this.FULL_CHUNK_HEIGHT)
    let srcPos = 0
    let destPos = 0
    const src = imgData.data
    const dest = chunkImgData.data
    let i: number
    let j: number
    let thisChunkHeight: number
    let elemsInThisChunk: number

    if (imgData.kind === 1) {
      const srcLength = src.byteLength
      const dest32 = new Uint32Array(dest.buffer, 0, dest.byteLength >> 2)
      const dest32DataLength = dest32.length
      const fullSrcDiff = (width + 7) >> 3
      const white = 0xffffffff
      const black = pdfjsLib.FeatureTest?.isLittleEndian ? 0xff000000 : 0x000000ff

      for (i = 0; i < totalChunks; i++) {
        thisChunkHeight = i < fullChunks ? this.FULL_CHUNK_HEIGHT : partialChunkHeight
        destPos = 0
        for (j = 0; j < thisChunkHeight; j++) {
          const srcDiff = srcLength - srcPos
          let k = 0
          const kEnd = srcDiff > fullSrcDiff ? width : srcDiff * 8 - 7
          const kEndUnrolled = kEnd & ~7
          let mask = 0
          let srcByte = 0
          for (; k < kEndUnrolled; k += 8) {
            srcByte = src[srcPos++]
            dest32[destPos++] = srcByte & 128 ? white : black
            dest32[destPos++] = srcByte & 64 ? white : black
            dest32[destPos++] = srcByte & 32 ? white : black
            dest32[destPos++] = srcByte & 16 ? white : black
            dest32[destPos++] = srcByte & 8 ? white : black
            dest32[destPos++] = srcByte & 4 ? white : black
            dest32[destPos++] = srcByte & 2 ? white : black
            dest32[destPos++] = srcByte & 1 ? white : black
          }
          for (; k < kEnd; k++) {
            if (mask === 0) {
              srcByte = src[srcPos++]
              mask = 128
            }
            dest32[destPos++] = srcByte & mask ? white : black
            mask >>= 1
          }
        }
        while (destPos < dest32DataLength) {
          dest32[destPos++] = 0
        }
        ctx.putImageData(chunkImgData, 0, i * this.FULL_CHUNK_HEIGHT)
      }
      return canvas
    }

    if (imgData.kind === 3) {
      j = 0
      elemsInThisChunk = width * this.FULL_CHUNK_HEIGHT * 4
      for (i = 0; i < fullChunks; i++) {
        dest.set(src.subarray(srcPos, srcPos + elemsInThisChunk))
        srcPos += elemsInThisChunk
        ctx.putImageData(chunkImgData, 0, j)
        j += this.FULL_CHUNK_HEIGHT
      }
      if (i < totalChunks) {
        elemsInThisChunk = width * partialChunkHeight * 4
        dest.set(src.subarray(srcPos, srcPos + elemsInThisChunk))
        ctx.putImageData(chunkImgData, 0, j)
      }
      return canvas
    }

    if (imgData.kind === 2) {
      thisChunkHeight = this.FULL_CHUNK_HEIGHT
      elemsInThisChunk = width * thisChunkHeight
      for (i = 0; i < totalChunks; i++) {
        if (i >= fullChunks) {
          thisChunkHeight = partialChunkHeight
          elemsInThisChunk = width * thisChunkHeight
        }
        destPos = 0
        for (j = elemsInThisChunk; j--; ) {
          dest[destPos++] = src[srcPos++]
          dest[destPos++] = src[srcPos++]
          dest[destPos++] = src[srcPos++]
          dest[destPos++] = 255
        }
        ctx.putImageData(chunkImgData, 0, i * this.FULL_CHUNK_HEIGHT)
      }
      return canvas
    }

    throw new Error(`bad image kind: ${imgData.kind}`)
  }
}
