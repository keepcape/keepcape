import type { MediaTypeHost } from '../MediaTypeHost'
import { CustomHtmlOptions } from '../html/CustomHtmlOptions'
import {
  registerFlowFileParser,
  type FlowFileParserOptions,
} from '../html/registerFlowFileParser'
import { FB2_EXTENSIONS } from './catalog'

export type RegisterFb2MediaTypeOptions = FlowFileParserOptions & {
  extensions?: string[]
}

export const registerFb2MediaType = (
  host: MediaTypeHost,
  options: CustomHtmlOptions | RegisterFb2MediaTypeOptions = {},
) => {
  const config: RegisterFb2MediaTypeOptions =
    options instanceof CustomHtmlOptions ? { htmlOptions: options } : options
  return registerFlowFileParser(
    host,
    config,
    () => (config.extensions?.length ? config.extensions : [...FB2_EXTENSIONS]),
    async (services, url, extension, parserOptions, hooks) => {
      const { Fb2FileParser } = await import('./fileParser/Fb2FileParser')
      return new Fb2FileParser(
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
