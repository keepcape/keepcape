import type { MediaTypeHost } from '../MediaTypeHost'
import { CustomHtmlOptions } from '../html/CustomHtmlOptions'
import {
  registerFlowFileParser,
  type FlowFileParserOptions,
} from '../html/registerFlowFileParser'
import { TEXT_EXTENSIONS } from './catalog'

export type RegisterTextMediaTypeOptions = FlowFileParserOptions & {
  extensions?: string[]
}

export const registerTextMediaType = (
  host: MediaTypeHost,
  options: CustomHtmlOptions | RegisterTextMediaTypeOptions = {},
) => {
  const config: RegisterTextMediaTypeOptions =
    options instanceof CustomHtmlOptions ? { htmlOptions: options } : options
  return registerFlowFileParser(
    host,
    config,
    () => (config.extensions?.length ? config.extensions : [...TEXT_EXTENSIONS]),
    async (services, url, extension, parserOptions, hooks) => {
      const { TextFileParser } = await import('./fileParser/TextFileParser')
      return new TextFileParser(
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
