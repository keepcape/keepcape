import {
  FontResource,
  type Font,
  type FontDisplay,
  type FontLoadOptions,
} from '@foxycape/core/kernal'
import { getExtension } from '@foxycape/core/kernal/common/path'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { checkIsAbsoluteUrl } from '@foxycape/core/kernal/common/url'
import { injectCssContent } from '@foxycape/core/kernal/html/injector'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IInternalUrlBuilder } from '@foxycape/core/kernal/services/internalUrlBuilder/IInternalUrlBuilder'
import type { IFileVisitor } from '@/fileVisitor'
import type { IFontActivator } from './IFontActivator'
import { unwrapFontFamily } from './fontFamily'

export type FontActivatorDependencies = {
  httpClient: IHttpClient
  internalUrlBuilder: IInternalUrlBuilder
  fileVisitor: IFileVisitor
}

const toErrorMessage = (error: unknown) => {
  if (error instanceof Error) {
    return error.message
  }
  return String(error)
}

const toNumericWeight = (weight: string) => {
  if (weight == 'normal' || weight == 'regular') {
    return '400'
  }
  if (weight == 'bold') {
    return '700'
  }
  if (weight == 'light' || weight == 'lighter') {
    return '300'
  }
  return weight
}

const resolveWeights = (font: Font, options?: FontLoadOptions) => {
  const weights = options?.weights ?? font.supportedFontWeight ?? ['400']
  return weights.map((weight) => toNumericWeight(weight))
}

const appendCssApiParams = (baseUrl: string, font: Font, options?: FontLoadOptions) => {
  let url: URL
  try {
    url = new URL(baseUrl)
  } catch {
    return baseUrl
  }
  if (!url.searchParams.has('family')) {
    const family = unwrapFontFamily(font.family)
    const weights = resolveWeights(font, options)
    url.searchParams.set('family', `${family}:wght@${weights.join(';')}`)
  }
  const display: FontDisplay = options?.display ?? 'swap'
  if (!url.searchParams.has('display')) {
    url.searchParams.set('display', display)
  }
  if (options?.text) {
    url.searchParams.set('text', options.text)
  }
  return url.toString()
}

export class FontActivator implements IFontActivator {
  private readonly importedBlobUrls = new Map<string, string>()

  constructor(private readonly dependencies: FontActivatorDependencies) {}

  releaseImportedFont(name: string) {
    const blobUrl = this.importedBlobUrls.get(name)
    if (!blobUrl) {
      return
    }
    URL.revokeObjectURL(blobUrl)
    this.importedBlobUrls.delete(name)
  }

  async fetchFontStylesheet(font: Font, options?: FontLoadOptions) {
    if (!font.cssApiUrl) {
      return ''
    }
    return this.fetchCssApi(font.cssApiUrl, font, options)
  }

  /**
   * Inject @font-face or CSS API rules into a document.
   * The caller decides which element uses the font family.
   */
  async activateFont(ownerDocument: Document, font: Font, options?: FontLoadOptions): Promise<void> {
    if (!ownerDocument) {
      return
    }
    const styleId = `custom-registered-font-${font.name}`
    const cssChunks: string[] = []
    if (font.cssApiUrl) {
      const css = await this.fetchCssApi(font.cssApiUrl, font, options)
      if (css) {
        cssChunks.push(css)
      }
    }
    const resources = [...(font.urls ?? [])]
    const importedResource = await this.resolveImportedResource(font)
    if (importedResource) {
      resources.push(importedResource)
    }
    const cssApiResources = resources.filter((resource) => resource.kind === 'css-api')
    for (const resource of cssApiResources) {
      const css = await this.fetchCssApi(resource.url, font, options)
      if (css) {
        cssChunks.push(css)
      }
    }
    const fileResources = resources.filter((resource) => (resource.kind ?? 'file') === 'file')
    if (fileResources.length > 0) {
      const faceCss = await this.buildFontFaceCss(font, fileResources, options)
      if (faceCss) {
        cssChunks.push(faceCss)
      }
    }
    if (cssChunks.length == 0) {
      return
    }
    injectCssContent(ownerDocument, cssChunks.join('\n'), true, styleId)
  }

  private async resolveFontUrl(url: string) {
    if (url.startsWith('blob:') || checkIsAbsoluteUrl(url)) {
      return url
    }
    return this.dependencies.internalUrlBuilder.getAbsoluteUrl(url)
  }

  private async fetchCssApi(baseUrl: string, font: Font, options?: FontLoadOptions) {
    const resolved = await this.resolveFontUrl(baseUrl)
    const requestUrl = appendCssApiParams(resolved, font, options)
    try {
      const css = await this.dependencies.httpClient.get(requestUrl, { responseType: 'text' })
      return typeof css === 'string' ? css : ''
    } catch (error) {
      console.warn('load font css fail. error:', toErrorMessage(error))
      return ''
    }
  }

  private async buildFontFaceCss(
    font: Font,
    fileResources: NonNullable<Font['urls']>,
    options?: FontLoadOptions,
  ) {
    const family = unwrapFontFamily(font.family)
    const srcParts: string[] = []
    for (const resource of fileResources) {
      const url = await this.resolveFontUrl(resource.url)
      if (!url.startsWith('blob:')) {
        try {
          await this.dependencies.httpClient.get(url)
        } catch (error) {
          console.warn('preload font fail. error:', toErrorMessage(error))
        }
      }
      let src = `url('${url}')`
      if (!isNullOrWhiteSpace(resource.format)) {
        src += ` format('${resource.format}')`
      }
      srcParts.push(src)
    }
    if (srcParts.length == 0) {
      return ''
    }
    const display: FontDisplay = options?.display ?? 'swap'
    const unicodeRange = fileResources.find((resource) => resource.unicodeRange)?.unicodeRange
    const weights = options?.weights
    let fontCss = '@font-face {'
    fontCss += `font-family: "${family}";`
    fontCss += `font-display: ${display};`
    if (weights?.length == 1) {
      fontCss += `font-weight: ${toNumericWeight(weights[0])};`
    }
    if (unicodeRange) {
      fontCss += `unicode-range: ${unicodeRange};`
    }
    fontCss += `src: ${srcParts.join(',')};`
    fontCss += '}'
    return fontCss
  }

  private async resolveImportedResource(font: Font) {
    if (font.source !== 'imported' || !font.opfsPath) {
      return undefined
    }
    let blobUrl = this.importedBlobUrls.get(font.name)
    if (!blobUrl) {
      const blob = await this.dependencies.fileVisitor.readFile(font.opfsPath)
      blobUrl = URL.createObjectURL(blob)
      this.importedBlobUrls.set(font.name, blobUrl)
    }
    const extension = (getExtension(font.opfsPath, true) ?? '.ttf').toLowerCase()
    const format = extension === '.otf' ? 'opentype' : 'truetype'
    return new FontResource(blobUrl, format)
  }
}
