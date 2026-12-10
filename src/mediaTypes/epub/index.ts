import type { MediaTypeHost } from '../MediaTypeHost'
import { CustomHtmlOptions } from '../html/CustomHtmlOptions'
import {
  registerFlowFileParser,
  type FlowFileParserOptions,
} from '../html/registerFlowFileParser'
import { EPUB_EXTENSIONS } from './catalog'

export type RegisterEpubMediaTypeOptions = FlowFileParserOptions & {
  extensions?: string[]
}

export const registerEpubMediaType = (
  host: MediaTypeHost,
  options: CustomHtmlOptions | RegisterEpubMediaTypeOptions = {},
) => {
  const config: RegisterEpubMediaTypeOptions =
    options instanceof CustomHtmlOptions ? { htmlOptions: options } : options
  return registerFlowFileParser(
    host,
    config,
    () => (config.extensions?.length ? config.extensions : [...EPUB_EXTENSIONS]),
    async (services, url, extension, parserOptions, hooks) => {
      const { EpubFileParser } = await import('./fileParser/EpubFileParser')
      return new EpubFileParser(
        services.fileDecrypter,
        services.fileProvider,
        services.fileUrlParser,
        services.httpClient,
        url,
        extension,
        parserOptions,
        hooks.contentNormalizer,
        hooks.symbolMeasure,
      )
    },
  ).then((prepared) => prepared.htmlOptions)
}
