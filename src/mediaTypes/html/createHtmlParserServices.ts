import type { IDocument, IFileParser, IFontLoader, Reader } from '@foxycape/core/kernal'
import { getHostService, type MediaTypeHost } from '../MediaTypeHost'
import type { IHtmlContentNormalizer } from '@foxycape/core/mediaTypes/html/IHtmlContentNormalizer'
import type { IHtmlSymbolMeasure } from '@foxycape/core/mediaTypes/html/IHtmlSymbolMeasure'
import type { HtmlFileParserOptions } from '@foxycape/core/mediaTypes/html/fileParser/IHtmlFileParser'
import type { HtmlOptions } from '@foxycape/core/mediaTypes/html/HtmlOptions'
import type { IHtmlImageLoader } from '@foxycape/core/mediaTypes/html/renderer/image/IHtmlImageLoader'
import type { ILanguageHighlighter } from '@foxycape/core/mediaTypes/html/renderer/style/ILanguageHighlighter'
import type { ImageViewerChromeSource, ImageViewerShare } from '@/image/viewer'
import type { IFontActivator } from '@/services/font/IFontActivator'
import { IDocumentFontProvider } from '@/services/font/IDocumentFontProvider'
import type { IImageSizeStorage } from '@/storage/IImageSizeStorage'
import type { IKVStorage } from '@/storage/IKVStorage'
import { applyBookFlowFormat, FlowFormatStore } from './format/flowFormat'
import type { CustomHtmlOptions } from './CustomHtmlOptions'
import { HtmlFontProvider } from './font/HtmlFontProvider'
import type { ProbeImageSize } from './image/collectHtmlImages'
import type { HtmlImageSizeOwnerIdSource } from './image/StoredHtmlImageLoader'
import type { ISaveImage } from '@/image/ISaveImage'
import type { ICollectedImage } from '@/image/ICollectedImage'
import type { IAskAiImage } from '@/image/askAi/IAskAiImage'
import type { IReaderMarkerLookup } from '@/services/mark/IReaderMarkerLookup'
import type { IMobileHistoryPort } from '@/reader-api/IMobileHistoryPort'
import type { ChatImagePorts } from '@/image/prepareChatImages'
import { HtmlMediaLoader } from './renderer/HtmlMediaLoader'
import { HtmlVideoFullscreenHistory } from './renderer/HtmlVideoFullscreenHistory'

export type HtmlParserHooks = {
  contentNormalizer?: IHtmlContentNormalizer
  symbolMeasure?: IHtmlSymbolMeasure
}

export const createHtmlParserOptions = (_htmlOptions: HtmlOptions): HtmlFileParserOptions => ({})

export type FlowRendererServices = {
  fontLoader: IFontLoader
  fontActivator: IFontActivator
  kv: IKVStorage
  probeImageSize: ProbeImageSize
  share?: ImageViewerShare
  chrome?: ImageViewerChromeSource
  imageSize?: IImageSizeStorage
  getOwnerId?: HtmlImageSizeOwnerIdSource
  saveImage: ISaveImage
  collectedImage: ICollectedImage
  chatImage?: ChatImagePorts
  askAiImage?: IAskAiImage
  markerLookup: IReaderMarkerLookup
  history?: IMobileHistoryPort
}

export type CreateHtmlRendererOptions = {
  defaultContentCssVariables?: Map<string, string> | Record<string, string>
  storage?: IKVStorage
  rendererServices?: FlowRendererServices
}

export const toVariableMap = (
  vars?: Map<string, string> | Record<string, string>,
): Map<string, string> | undefined => {
  if (!vars) {
    return undefined
  }
  if (vars instanceof Map) {
    return vars
  }
  return new Map(Object.entries(vars))
}

const applyStoredBookFlowFormat = async (
  owner: Reader,
  htmlOptions: CustomHtmlOptions,
  storage?: IKVStorage,
) => {
  applyBookFlowFormat(htmlOptions)
  const simpleId = owner.context?.id
  if (!simpleId || !storage) {
    return
  }
  const stored = await new FlowFormatStore(storage).getBookFlowFormat({
    simpleId,
  })
  applyBookFlowFormat(htmlOptions, stored)
}

export const createHtmlRenderer = async (
  owner: Reader,
  fileParser: IFileParser,
  readerContainer: HTMLElement,
  htmlOptions: CustomHtmlOptions,
  extras?: CreateHtmlRendererOptions,
) => {
  const services = extras?.rendererServices
  if (!services) {
    throw new Error('Keepcape reader: HTML renderer services are unavailable')
  }
  const [{ HtmlRenderer }, { HtmlImageController }, { StoredHtmlImageLoader }, { HtmlImageLoader }] = await Promise.all([
    import('@foxycape/core/mediaTypes/html/renderer/HtmlRenderer'),
    import('./image/HtmlImageController'),
    import('./image/StoredHtmlImageLoader'),
    import('./image/imageLoader/HtmlImageLoader'),
  ])
  await applyStoredBookFlowFormat(owner, htmlOptions, extras?.storage)

  class CustomHtmlRenderer extends HtmlRenderer {
    private readonly imageController: InstanceType<typeof HtmlImageController>
    readonly fontProvider:IDocumentFontProvider
    private languageHighlighter?: ILanguageHighlighter
    private readonly mediaLoader: HtmlMediaLoader
    private readonly videoFullscreenHistory: HtmlVideoFullscreenHistory

    constructor() {
      super(owner, fileParser, readerContainer, htmlOptions)
      this.mediaLoader = new HtmlMediaLoader(owner)
      this.videoFullscreenHistory = new HtmlVideoFullscreenHistory(owner, services.history)
      this.addDocumentPreprocess(this.mediaLoader.preprocessObjects)
      this.imageController = new HtmlImageController(
        this,
        htmlOptions,
        services.probeImageSize,
        services.saveImage,
        services.collectedImage,
        services.share,
        services.chrome,
        services.chatImage,
        services.askAiImage,
        services.markerLookup,
        services.history,
      )
      this.fontProvider = new HtmlFontProvider(
        this,
        services.fontLoader,
        services.kv,
        services.fontActivator,
      )
      this.addDocumentPreprocess(this.activateCurrentFont)
    }

    protected override async getHighlighter(): Promise<ILanguageHighlighter | undefined> {
      if (!htmlOptions.enableFormatCodeBlock) {
        return undefined
      }
      if (!this.languageHighlighter) {
        const { LanguageHighlighter } = await import('./style/LanguageHighlighter')
        this.languageHighlighter = new LanguageHighlighter(this)
      }
      return this.languageHighlighter
    }

    protected override createImageLoader(): IHtmlImageLoader {
      if (!services.imageSize || !services.getOwnerId) {
        return new HtmlImageLoader(this, this.rendererViewport, htmlOptions)
      }
      return new StoredHtmlImageLoader(
        this,
        this.rendererViewport,
        htmlOptions,
        services.imageSize,
        services.getOwnerId,
      )
    }

    tryOpenImageFromTarget = (target: Element | null, doc?: IDocument) =>
      this.imageController.tryOpenFromTarget(target, doc)

    private activateCurrentFont = async (doc: IDocument) => {
      if (htmlOptions.enableLocalFonts) {
        await services.fontLoader.loadLocalFonts(false)
      }
      await this.fontProvider.activateFont(doc)
    }

    override async dispose(): Promise<void> {
      await this.videoFullscreenHistory.dispose()
      await this.mediaLoader.dispose()
      await this.imageController.dispose()
      await this.fontProvider.dispose()
      await this.languageHighlighter?.dispose()
      this.languageHighlighter = undefined
      await super.dispose()
    }
  }

  const renderer = new CustomHtmlRenderer()
  const defaultContentCssVariables = toVariableMap(extras?.defaultContentCssVariables)
  if (defaultContentCssVariables) {
    renderer.styleProvider.initialize(defaultContentCssVariables)
  }
  await renderer.fontProvider.initialize()
  return renderer
}

export const resolveHtmlParserServices = async (host: MediaTypeHost) => {
  const fileUrlParser = await getHostService(host, 'fileUrlParser', true)
  const httpClient = await getHostService(host, 'httpClient', true)
  const fileDecrypter = await getHostService(host, 'fileDecrypter', false)
  const fileProvider = await getHostService(host, 'fileProvider', false)

  if (!fileUrlParser || !httpClient) {
    throw new Error('Keepcape reader: required HTML parser services are unavailable')
  }

  return {
    fileDecrypter,
    fileProvider,
    fileUrlParser,
    httpClient,
  }
}
