import type { MediaTypeHost } from '../MediaTypeHost'
import { CustomHtmlOptions } from '../html/CustomHtmlOptions'
import {
  createHtmlParserOptions,
  createHtmlRenderer,
  resolveHtmlParserServices,
  type HtmlParserHooks,
} from '../html/createHtmlParserServices'
import { registerHtmlTextTranslator } from '../html/fulltext/registerHtmlTextTranslator'
import { registerHtmlSearcher } from '../html/search/registerHtmlSearcher'
import { registerFlowTextBuilder } from '../html/text/registerFlowTextBuilder'
import { registerHtmlTtsTextProvider } from '../html/text/registerHtmlTtsTextProvider'
import { EPUB_EXTENSIONS } from './catalog'
import { registerHtmlInteraction } from '../html/interaction/registerHtmlInteraction'

export type RegisterEpubMediaTypeOptions = HtmlParserHooks & {
  htmlOptions?: CustomHtmlOptions
  extensions?: string[]
  defaultContentCssVariables?: Map<string, string> | Record<string, string>
}

export const registerEpubMediaType = (
  host: MediaTypeHost,
  options: CustomHtmlOptions | RegisterEpubMediaTypeOptions = {},
) => {
  const config: RegisterEpubMediaTypeOptions =
    options instanceof CustomHtmlOptions ? { htmlOptions: options } : options
  registerFlowTextBuilder()
  registerHtmlSearcher()
  registerHtmlTtsTextProvider()
  registerHtmlTextTranslator()
  registerHtmlInteraction()
  const htmlOptions = Object.assign(new CustomHtmlOptions(), config.htmlOptions)
  const extensions = config.extensions?.length ? config.extensions : [...EPUB_EXTENSIONS]
  const parserOptions = createHtmlParserOptions(htmlOptions)

  host.mediaTypeRegistry.register(
    extensions,
    async (url, extension) => {
      const [{ EpubFileParser }, services] = await Promise.all([
        import('./fileParser/EpubFileParser'),
        resolveHtmlParserServices(host),
      ])
      return new EpubFileParser(
        services.fileDecrypter as any,
        services.fileProvider as any,
        services.fileUrlParser,
        services.httpClient,
        url,
        extension,
        parserOptions,
        config.contentNormalizer,
        config.symbolMeasure,
      )
    },
    async (owner, fileParser, readerContainer) => {
      return createHtmlRenderer(owner, fileParser, readerContainer, htmlOptions, {
        defaultContentCssVariables: config.defaultContentCssVariables,
      })
    },
  )

  return htmlOptions
}
