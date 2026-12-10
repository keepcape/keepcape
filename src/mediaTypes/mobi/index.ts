import type { MediaTypeHost } from '../MediaTypeHost'
import { CustomHtmlOptions } from '../html/CustomHtmlOptions'
import {
  registerFlowFileParser,
  type FlowFileParserOptions,
} from '../html/registerFlowFileParser'
import { MOBI_EXTENSIONS } from './catalog'

export type RegisterMobiMediaTypeOptions = FlowFileParserOptions & {
  extensions?: string[]
}

export const registerMobiMediaType = (
  host: MediaTypeHost,
  options: CustomHtmlOptions | RegisterMobiMediaTypeOptions = {},
) => {
  const config: RegisterMobiMediaTypeOptions =
    options instanceof CustomHtmlOptions ? { htmlOptions: options } : options
  return registerFlowFileParser(
    host,
    config,
    () => (config.extensions?.length ? config.extensions : [...MOBI_EXTENSIONS]),
    async (services, url, extension, parserOptions, hooks) => {
      const { MobiFileParser } = await import('./fileParser/MobiFileParser')
      return new MobiFileParser(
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
