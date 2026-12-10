import { HtmlOptions } from '@foxycape/core/mediaTypes/html/HtmlOptions'
import type { MediaTypeHost } from '../MediaTypeHost'
import { CustomHtmlOptions } from './CustomHtmlOptions'
import { HTML_EXTENSIONS } from './catalog'
import {
  registerFlowFileParser,
  type FlowFileParserOptions,
  type PreparedFlowMedia,
} from './registerFlowFileParser'

export type RegisterHtmlMediaTypeOptions = FlowFileParserOptions

export type RegisteredHtmlMediaType = PreparedFlowMedia

/**
 * Register the HTML media type (parser + renderer).
 * Loads the shared flow format record when storage is provided.
 */
export const registerHtmlMediaType = (
  host: MediaTypeHost,
  options: CustomHtmlOptions | RegisterHtmlMediaTypeOptions = {},
): Promise<RegisteredHtmlMediaType> => {
  const config: RegisterHtmlMediaTypeOptions =
    options instanceof CustomHtmlOptions ? { htmlOptions: options } : options
  return registerFlowFileParser(
    host,
    config,
    (htmlOptions) => Array.from(new Set([...(htmlOptions.htmlExtensions ?? HTML_EXTENSIONS), '.htm'])),
    async (services, url, extension, parserOptions, hooks) => {
      const { HtmlFileParser } = await import('@foxycape/core/mediaTypes/html/fileParser/HtmlFileParser')
      return new HtmlFileParser(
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
  )
}

export { ContentCssVariables } from '@foxycape/core/mediaTypes/html/renderer/style/ContentCssVariables'
export { HtmlOptions }
export { CustomHtmlOptions } from './CustomHtmlOptions'
export { createHtmlParserOptions, resolveHtmlParserServices } from './createHtmlParserServices'
export type { HtmlParserHooks } from './createHtmlParserServices'
export { HtmlFontProvider } from './font/HtmlFontProvider'
export { hasFontProvider } from './font/fontProviderChecker'
