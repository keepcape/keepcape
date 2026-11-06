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
import { MOBI_EXTENSIONS } from './catalog'
import { registerHtmlInteraction } from '../html/interaction/registerHtmlInteraction'

export type RegisterMobiMediaTypeOptions = HtmlParserHooks & {
  htmlOptions?: CustomHtmlOptions
  extensions?: string[]
  defaultContentCssVariables?: Map<string, string> | Record<string, string>
}

export const registerMobiMediaType = (
  host: MediaTypeHost,
  options: CustomHtmlOptions | RegisterMobiMediaTypeOptions = {},
) => {
  const config: RegisterMobiMediaTypeOptions =
    options instanceof CustomHtmlOptions ? { htmlOptions: options } : options
  registerFlowTextBuilder()
  registerHtmlSearcher()
  registerHtmlTtsTextProvider()
  registerHtmlTextTranslator()
  registerHtmlInteraction()
  const htmlOptions = Object.assign(new CustomHtmlOptions(), config.htmlOptions)
  const extensions = config.extensions?.length ? config.extensions : [...MOBI_EXTENSIONS]
  const parserOptions = createHtmlParserOptions(htmlOptions)

  host.mediaTypeRegistry.register(
    extensions,
    async (url, extension) => {
      const [{ MobiFileParser }, services] = await Promise.all([
        import('./fileParser/MobiFileParser'),
        resolveHtmlParserServices(host),
      ])
      return new MobiFileParser(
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
