import type { IDocument, IFileParser, IFontProvider, Reader } from '@foxycape/core/kernal'
import { getHostService, type MediaTypeHost } from '../MediaTypeHost'
import type { IHtmlContentNormalizer } from '@foxycape/core/mediaTypes/html/IHtmlContentNormalizer'
import type { IHtmlSymbolMeasure } from '@foxycape/core/mediaTypes/html/IHtmlSymbolMeasure'
import type { HtmlFileParserOptions } from '@foxycape/core/mediaTypes/html/fileParser/IHtmlFileParser'
import type { HtmlOptions } from '@foxycape/core/mediaTypes/html/HtmlOptions'
import type { IHtmlImageLoader } from '@foxycape/core/mediaTypes/html/renderer/image/IHtmlImageLoader'
import type { ILanguageHighlighter } from '@foxycape/core/mediaTypes/html/renderer/style/ILanguageHighlighter'
import { getHostContext, hasHostContext } from '@/hostContext'
import { applyBookFlowFormat, FlowFormatStore } from './format/flowFormat'
import type { CustomHtmlOptions } from './CustomHtmlOptions'
import { HtmlFontProvider } from './font/HtmlFontProvider'
import { IDocumentFontProvider } from '@/services/font/IDocumentFontProvider'
import { HtmlMediaLoader } from './renderer/HtmlMediaLoader'
import { HtmlVideoFullscreenHistory } from './renderer/HtmlVideoFullscreenHistory'

export type HtmlParserHooks = {
  contentNormalizer?: IHtmlContentNormalizer
  symbolMeasure?: IHtmlSymbolMeasure
}

export const createHtmlParserOptions = (_htmlOptions: HtmlOptions): HtmlFileParserOptions => ({})

export type CreateHtmlRendererOptions = {
  defaultContentCssVariables?: Map<string, string> | Record<string, string>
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

const applyStoredBookFlowFormat = async (owner: Reader, htmlOptions: CustomHtmlOptions) => {
  applyBookFlowFormat(htmlOptions)
  const simpleId = owner.context?.id
  if (!simpleId || !hasHostContext()) {
    return
  }
  const stored = await new FlowFormatStore(getHostContext().storage.kv).getBookFlowFormat({
    simpleId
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
  const [{ HtmlRenderer }, { HtmlImageController }, { StoredHtmlImageLoader }] = await Promise.all([
    import('@foxycape/core/mediaTypes/html/renderer/HtmlRenderer'),
    import('./image/HtmlImageController'),
    import('./image/StoredHtmlImageLoader'),
  ])
  await applyStoredBookFlowFormat(owner, htmlOptions)

  class CustomHtmlRenderer extends HtmlRenderer {
    private readonly imageController: InstanceType<typeof HtmlImageController>
    readonly fontProvider:IDocumentFontProvider
    private languageHighlighter?: ILanguageHighlighter
    private readonly mediaLoader: HtmlMediaLoader
    private readonly videoFullscreenHistory: HtmlVideoFullscreenHistory

    constructor() {
      super(owner, fileParser, readerContainer, htmlOptions)
      this.mediaLoader = new HtmlMediaLoader(owner)
      this.videoFullscreenHistory = new HtmlVideoFullscreenHistory(owner)
      this.addDocumentPreprocess(this.mediaLoader.preprocessObjects)
      this.imageController = new HtmlImageController(
        this,
        htmlOptions,
        (source) => getHostContext().globalWorker.getImageSize(source),
      )
      const { fontLoader, storage, fontActivator } = getHostContext()
      this.fontProvider = new HtmlFontProvider(this, fontLoader, storage.kv, fontActivator)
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
      if (!hasHostContext()) {
        return super.createImageLoader()
      }
      const { storage, account } = getHostContext()
      return new StoredHtmlImageLoader(
        this,
        this.rendererViewport,
        htmlOptions,
        storage.imageSize,
        () => account.getOwnerId(),
      )
    }

    tryOpenImageFromTarget = (target: Element | null, doc?: IDocument) =>
      this.imageController.tryOpenFromTarget(target, doc)

    private activateCurrentFont = async (doc: IDocument) => {
      if (htmlOptions.enableLocalFonts && hasHostContext()) {
        await getHostContext().fontLoader.loadLocalFonts(false)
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
