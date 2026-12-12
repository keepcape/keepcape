import {
  ExtractImageOptions,
  ImageDescriptor,
  yieldToMain,
  type IDocument,
} from '@foxycape/core/kernal'
import { parseNumber } from '@foxycape/core/kernal/common/number'
import { checkIsAbsoluteUrl, checkIsBlobUrl } from '@foxycape/core/kernal/common/url'
import { compareTagName, getElementIndex } from '@foxycape/core/kernal/html/finder'
import { isHtmlPlaceholderImageUrl } from '@foxycape/core/mediaTypes/html/renderer/image/htmlImagePlaceholderUrl'
import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import type { ImageSize, ImageSource } from '@/image/IImage'

export type HtmlImageElement = HTMLImageElement | SVGImageElement

export const isHtmlImageElement = (element: Element | null): element is HtmlImageElement => {
  if (!element) return false
  return compareTagName(element.tagName, 'IMG') || compareTagName(element.tagName, 'IMAGE')
}

const isDisplayBitmap = (element: Element) => element.getAttribute('data-display-bitmap') === 'true'

export const getHtmlImageUrl = (element: Element) => {
  if (compareTagName(element.tagName, 'IMAGE')) {
    return (
      element.getAttribute('data-src') ??
      (isDisplayBitmap(element)
        ? ''
        : element.getAttribute('xlink:href') ?? element.getAttribute('href') ?? '')
    )
  }
  const dataSrc = element.getAttribute('data-src')
  if (dataSrc) {
    return dataSrc
  }
  if (isDisplayBitmap(element)) {
    return ''
  }
  return element.getAttribute('src') ?? ''
}

export const isReadyImageUrl = (url: string) =>
  !isHtmlPlaceholderImageUrl(url) &&
  (checkIsAbsoluteUrl(url) || checkIsBlobUrl(url) || url.startsWith('data:'))

const pickReadyImageUrl = (...candidates: Array<string | null | undefined>) => {
  for (const candidate of candidates) {
    if (candidate && isReadyImageUrl(candidate)) {
      return candidate
    }
  }
  return candidates.find((candidate) => !!candidate) ?? ''
}

export const getHtmlImageAccessibleUrl = (element: Element) => {
  if (isDisplayBitmap(element)) {
    return ''
  }
  if (compareTagName(element.tagName, 'IMAGE')) {
    const svgImage = element as SVGImageElement
    return pickReadyImageUrl(
      element.getAttribute('xlink:href'),
      element.getAttribute('href'),
      svgImage.href?.baseVal,
    )
  }
  return pickReadyImageUrl(element.getAttribute('src'))
}

export const getHtmlImageSize = (element: Element) => {
  const dataWidth = parseNumber(element.getAttribute('data-width') ?? '', 0)
  const dataHeight = parseNumber(element.getAttribute('data-height') ?? '', 0)
  if (dataWidth > 0 && dataHeight > 0) {
    return { width: dataWidth, height: dataHeight }
  }
  if (compareTagName(element.tagName, 'IMG')) {
    const image = element as HTMLImageElement
    return {
      width: image.naturalWidth || image.clientWidth,
      height: image.naturalHeight || image.clientHeight,
    }
  }
  return {
    width: (element as HTMLElement).clientWidth,
    height: (element as HTMLElement).clientHeight,
  }
}

export const isTinyDisplayedHtmlImage = (element: Element) => {
  if (element.clientWidth > 0 && element.clientWidth <= 50) {
    return true
  }
  if (element.clientHeight > 0 && element.clientHeight <= 50) {
    return true
  }
  return false
}

export const isPreviewableHtmlImage = (
  element: Element,
  minWidth: number,
  minHeight: number,
) => {
  if (!isHtmlImageElement(element)) {
    return false
  }
  if (isTinyDisplayedHtmlImage(element)) {
    return false
  }
  const size = getHtmlImageSize(element)
  if (size.width > 0 && size.width < minWidth) {
    return false
  }
  if (size.height > 0 && size.height < minHeight) {
    return false
  }
  return !!getHtmlImageUrl(element)
}

/** Hover lens: match old HtmlImageToolbar (skip only tiny 50x50 decorations). */
export const isLensHtmlImage = (element: Element) => {
  if (!isHtmlImageElement(element)) {
    return false
  }
  if (
    element.clientWidth > 0 &&
    element.clientHeight > 0 &&
    element.clientWidth <= 50 &&
    element.clientHeight <= 50
  ) {
    return false
  }
  return !!getHtmlImageUrl(element)
}

export const createHtmlImageDescriptor = (doc: IDocument, element: Element) => {
  const imageUrl = getHtmlImageUrl(element)
  if (!imageUrl) {
    return null
  }
  const root = element.ownerDocument ?? doc.getContentContainer()
  const tagIndex = getElementIndex(root, element)
  const descriptor = new ImageDescriptor(imageUrl, doc.url, element.tagName, tagIndex)
  const size = getHtmlImageSize(element)
  if (size.width > 0) {
    descriptor.width = size.width
  }
  if (size.height > 0) {
    descriptor.height = size.height
  }
  const accessible = getHtmlImageAccessibleUrl(element)
  if (accessible && isReadyImageUrl(accessible)) {
    descriptor.accessibleImageUrl = accessible
  } else if (isReadyImageUrl(imageUrl)) {
    descriptor.accessibleImageUrl = imageUrl
  }
  return descriptor
}

export const collectHtmlDocumentImages = (
  doc: IDocument,
  minWidth: number,
  minHeight: number,
) => {
  const container = doc.getContentContainer()
  if (!container) {
    return []
  }
  const root = container.ownerDocument ?? container
  const elements = [
    ...root.getElementsByTagName('img'),
    ...root.getElementsByTagName('image'),
  ]
  const descriptors: ImageDescriptor[] = []
  for (const element of elements) {
    if (!isPreviewableHtmlImage(element, minWidth, minHeight)) {
      continue
    }
    const descriptor = createHtmlImageDescriptor(doc, element)
    if (descriptor) {
      descriptors.push(descriptor)
    }
  }
  return descriptors
}

export type ProbeImageSize = (source: ImageSource) => Promise<ImageSize>

const descriptorCache = new WeakMap<IHtmlDocument, Map<string, ImageDescriptor[]>>()

const getCacheKey = (options?: ExtractImageOptions) =>
  JSON.stringify({
    minWidth: options?.minWidth ?? 0,
    minHeight: options?.minHeight ?? 0,
    includeSvgInternalImage: options?.includeSvgInternalImage,
    skipTinyImages: true,
  })

const resolveMissingImageSize = async (
  doc: IHtmlDocument,
  imageUrl: string,
  probeImageSize?: ProbeImageSize,
) => {
  if (!probeImageSize) {
    return { width: 0, height: 0 }
  }
  try {
    const blob = await doc.fileParser.getFile(imageUrl, doc.url, 'blob')
    if (!blob || blob.size <= 0) {
      return { width: 0, height: 0 }
    }
    return await probeImageSize(blob)
  } catch {
    return { width: 0, height: 0 }
  }
}

export const collectHtmlDocImages = async (
  doc: IHtmlDocument,
  options?: ExtractImageOptions,
  probeImageSize?: ProbeImageSize,
) => {
  const key = getCacheKey(options)
  const cached = descriptorCache.get(doc)?.get(key)
  if (cached) {
    for (const descriptor of cached) {
      if (descriptor.accessibleImageUrl?.startsWith('blob:')) {
        descriptor.accessibleImageUrl = undefined
      }
    }
    return cached
  }

  const minWidth = options?.minWidth ?? 0
  const minHeight = options?.minHeight ?? 0
  const liveContainer = doc.getLoadStatus() === 'success' ? doc.getContentContainer() : null
  const container = liveContainer ?? (await doc.getVirtualContentContainer())
  if (!container) {
    return []
  }

  const root = container.ownerDocument ?? container
  const elements = [
    ...root.getElementsByTagName('img'),
    ...root.getElementsByTagName('image'),
  ]
  const descriptors: ImageDescriptor[] = []
  for (const element of elements) {
    if (options?.aborted?.()) {
      break
    }
    if (isTinyDisplayedHtmlImage(element)) {
      continue
    }
    const imageUrl = getHtmlImageUrl(element)
    if (!imageUrl) {
      continue
    }
    const descriptor = createHtmlImageDescriptor(doc, element)
    if (!descriptor) {
      continue
    }
    let width = descriptor.width ?? 0
    let height = descriptor.height ?? 0
    if ((minWidth > 0 || minHeight > 0) && (width <= 0 || height <= 0)) {
      const size = await resolveMissingImageSize(doc, imageUrl, probeImageSize)
      width = size.width
      height = size.height
      if (width > 0) {
        descriptor.width = width
      }
      if (height > 0) {
        descriptor.height = height
      }
      await yieldToMain()
    }
    if (width > 0 && height > 0) {
      if (width < minWidth || height < minHeight) {
        continue
      }
    } else if (minWidth > 0 || minHeight > 0) {
      continue
    }
    descriptors.push(descriptor)
  }

  if (!options?.aborted?.()) {
    const byKey = descriptorCache.get(doc) ?? new Map<string, ImageDescriptor[]>()
    byKey.set(key, descriptors)
    descriptorCache.set(doc, byKey)
  }
  return descriptors
}

export const collectHtmlRendererImages = async (
  renderer: IHtmlRenderer,
  options?: ExtractImageOptions,
  callback?: (url: string, images: ImageDescriptor[]) => void,
  probeImageSize?: ProbeImageSize,
) => {
  const imageDescriptors: ImageDescriptor[] = []
  for (const doc of renderer.getDocuments()) {
    if (options?.aborted?.()) {
      break
    }
    const docImages = await collectHtmlDocImages(doc, options, probeImageSize)
    imageDescriptors.push(...docImages)
    callback?.(doc.url, docImages)
    await yieldToMain()
  }
  return imageDescriptors
}

export const toViewportRect = (element: Element) => {
  const rect = element.getBoundingClientRect()
  const frame = element.ownerDocument.defaultView?.frameElement
  if (!frame) {
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    }
  }
  const frameRect = frame.getBoundingClientRect()
  return {
    left: frameRect.left + rect.left,
    top: frameRect.top + rect.top,
    right: frameRect.left + rect.right,
    bottom: frameRect.top + rect.bottom,
    width: rect.width,
    height: rect.height,
  }
}
