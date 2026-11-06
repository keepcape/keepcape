import { checkIsAbsoluteUrl } from '@foxycape/core/kernal/common/url'
import { isReadyImageUrl } from './collectHtmlImages'

export type ViewerImageSize = {
  width: number
  height: number
}

export type PrepareViewerImageSourceOptions = {
  reusableSrc?: string
  liveAccessibleUrl?: string
  fallbackWidth?: number
  fallbackHeight?: number
  persistentUrl?: string
  fileRequestUrl: string
  getFile: (url: string) => Promise<Blob | null | undefined>
  probeSize: (src: string) => Promise<ViewerImageSize>
  createObjectUrl?: (blob: Blob) => string
  cloneReadyUrl?: (url: string) => Promise<string>
}

const isTransientReadyUrl = (url: string) => url.startsWith('blob:') || url.startsWith('data:')

export const isSvgImageBlob = (blob: Blob) => {
  const type = (blob.type || '').toLowerCase()
  return type === 'image/svg+xml' || type === 'image/svg'
}

export const readNestedSvgImageHref = (svgXml: string) => {
  const parser = new DOMParser()
  const svgDoc = parser.parseFromString(svgXml, 'image/svg+xml')
  const svgImage = svgDoc.querySelector('image')
  if (!svgImage) {
    return ''
  }
  return svgImage.getAttribute('xlink:href') ?? svgImage.getAttribute('href') ?? ''
}

export const cloneReadyImageObjectUrl = async (url: string) => {
  const response = await fetch(url)
  const blob = await response.blob()
  if (!blob.size) {
    throw new Error('Image not found')
  }
  return URL.createObjectURL(blob)
}

export const resolveSvgViewerBlob = async (
  blob: Blob,
  loadNested: (href: string) => Promise<Blob | null | undefined>,
  createObjectUrl: (next: Blob) => string = (next) => URL.createObjectURL(next),
) => {
  const svgXml = await blob.text()
  const nestedHref = readNestedSvgImageHref(svgXml).trim()
  if (!nestedHref) {
    return { src: `data:image/svg+xml,${encodeURIComponent(svgXml)}` }
  }
  if (checkIsAbsoluteUrl(nestedHref)) {
    return { src: nestedHref }
  }
  const nestedBlob = await loadNested(nestedHref)
  if (!nestedBlob || nestedBlob.size <= 0) {
    throw new Error('Image not found')
  }
  if (isSvgImageBlob(nestedBlob)) {
    return { src: `data:image/svg+xml,${encodeURIComponent(await nestedBlob.text())}` }
  }
  return { src: createObjectUrl(nestedBlob), blob: nestedBlob }
}

const resolveReusableSrc = async (
  url: string | undefined,
  cloneReadyUrl: (next: string) => Promise<string>,
) => {
  if (!url || !isReadyImageUrl(url)) {
    return undefined
  }
  if (!isTransientReadyUrl(url)) {
    return url
  }
  try {
    return await cloneReadyUrl(url)
  } catch {
    return undefined
  }
}

export const prepareViewerImageSource = async (
  options: PrepareViewerImageSourceOptions,
): Promise<{ src: string; width: number; height: number }> => {
  const createObjectUrl = options.createObjectUrl ?? ((blob) => URL.createObjectURL(blob))
  const cloneReadyUrl = options.cloneReadyUrl ?? cloneReadyImageObjectUrl

  let src =
    (await resolveReusableSrc(options.reusableSrc, cloneReadyUrl)) ??
    (await resolveReusableSrc(options.liveAccessibleUrl, cloneReadyUrl)) ??
    options.persistentUrl

  if (!src) {
    const blob = await options.getFile(options.fileRequestUrl)
    if (!blob || blob.size <= 0) {
      throw new Error('Image not found')
    }
    if (isSvgImageBlob(blob)) {
      src = (await resolveSvgViewerBlob(blob, options.getFile, createObjectUrl)).src
    } else {
      src = createObjectUrl(blob)
    }
  }

  let width = options.fallbackWidth ?? 0
  let height = options.fallbackHeight ?? 0
  if ((!width || !height) && src) {
    try {
      const size = await options.probeSize(src)
      width = size.width
      height = size.height
    } catch {
      // Keep DOM / descriptor fallbacks when SVG or worker probing fails.
    }
  }

  if (!src || !width || !height) {
    throw new Error('Image not found')
  }
  return { src, width, height }
}
