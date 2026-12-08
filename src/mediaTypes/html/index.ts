import { HtmlOptions } from '@foxycape/core/mediaTypes/html/HtmlOptions'
import type { MediaTypeHost } from '../MediaTypeHost'
import { CustomHtmlOptions } from './CustomHtmlOptions'
import {
  createHtmlParserOptions,
  createHtmlRenderer,
  resolveHtmlParserServices,
  type HtmlParserHooks,
} from './createHtmlParserServices'
import { registerHtmlTextTranslator } from './fulltext/registerHtmlTextTranslator'
import { registerHtmlSearcher } from './search/registerHtmlSearcher'
import { registerFlowTextBuilder } from './text/registerFlowTextBuilder'
import { registerHtmlTtsTextProvider } from './text/registerHtmlTtsTextProvider'
import { HTML_EXTENSIONS } from './catalog'
import { applyFlowFormat, FlowFormatStore } from './format/flowFormat'
import { registerHtmlInteraction } from './interaction/registerHtmlInteraction'
import type { IKVStorage } from '@/storage/IKVStorage'
import { registerStoredThemeAlpha } from '@/theme/apply-stored-theme'

let themeAlphaRegistered = false

const registerHtmlThemeAlpha = () => {
  if (themeAlphaRegistered) {
    return
  }
  themeAlphaRegistered = true
  registerStoredThemeAlpha({
    supports: () => true,
    readAlpha: async (storage) => {
      const record = await new FlowFormatStore(storage).getFlowFormat()
      return record?.contentTextColorAlpha
    },
  })
}

export type RegisterHtmlMediaTypeOptions = HtmlParserHooks & {
  htmlOptions?: CustomHtmlOptions
  /** Injected default content-area CSS variables; overrides ContentCssVariables defaults */
  defaultContentCssVariables?: Map<string, string> | Record<string, string>
  storage?: IKVStorage
}

export type RegisteredHtmlMediaType = {
  htmlOptions: CustomHtmlOptions
  defaultContentCssVariables?: Map<string, string> | Record<string, string>
  contentTextColorAlpha?: number
}

/**
 * Register the HTML media type (parser + renderer).
 * Loads the shared flow format record when storage is provided.
 */
export const registerHtmlMediaType = async (
  host: MediaTypeHost,
  options: CustomHtmlOptions | RegisterHtmlMediaTypeOptions = {},
): Promise<RegisteredHtmlMediaType> => {
  const config: RegisterHtmlMediaTypeOptions =
    options instanceof CustomHtmlOptions ? { htmlOptions: options } : options
  registerFlowTextBuilder()
  registerHtmlSearcher()
  registerHtmlTtsTextProvider()
  registerHtmlTextTranslator()
  registerHtmlInteraction()
  registerHtmlThemeAlpha()

  const stored = config.storage
    ? await new FlowFormatStore(config.storage).getFlowFormat()
    : undefined
  const applied = applyFlowFormat(stored)
  const htmlOptions = Object.assign(applied.htmlOptions, config.htmlOptions)
  const defaultContentCssVariables = config.defaultContentCssVariables ?? applied.styles
  const extensions = Array.from(
    new Set([...(htmlOptions.htmlExtensions ?? HTML_EXTENSIONS), '.htm']),
  )
  const parserOptions = createHtmlParserOptions(htmlOptions)

  host.mediaTypeRegistry.register(
    extensions,
    async (url, extension) => {
      const [{ HtmlFileParser }, services] = await Promise.all([
        import('@foxycape/core/mediaTypes/html/fileParser/HtmlFileParser'),
        resolveHtmlParserServices(host),
      ])
      return new HtmlFileParser(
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
        defaultContentCssVariables,
      })
    },
  )

  return {
    htmlOptions,
    defaultContentCssVariables,
    contentTextColorAlpha: stored?.contentTextColorAlpha,
  }
}

export { ContentCssVariables } from '@foxycape/core/mediaTypes/html/renderer/style/ContentCssVariables'
export { HtmlOptions }
export { CustomHtmlOptions } from './CustomHtmlOptions'
export { createHtmlParserOptions, resolveHtmlParserServices } from './createHtmlParserServices'
export type { HtmlParserHooks } from './createHtmlParserServices'
export { HtmlFontProvider } from './font/HtmlFontProvider'
export { hasFontProvider } from './font/fontProviderChecker'
