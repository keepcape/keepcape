import type { IFileParser, IFileDecrypter } from '@foxycape/core/kernal'
import type { IFileProvider } from '@foxycape/core/kernal/services/file/IFileProvider'
import type { IKVStorage } from '@/storage/IKVStorage'
import { claimHostExtensions } from '../claimHostExtensions'
import type { MediaTypeHost } from '../MediaTypeHost'
import {
  createHtmlParserOptions,
  createHtmlRenderer,
  resolveHtmlParserServices,
  type FlowRendererServices,
  type HtmlParserHooks,
} from './createHtmlParserServices'
import type { CustomHtmlOptions } from './CustomHtmlOptions'
import { prepareFlowMedia, type PreparedFlowMedia } from './prepareFlowMedia'

export type { PreparedFlowMedia } from './prepareFlowMedia'

export type FlowFileParserOptions = HtmlParserHooks & {
  htmlOptions?: CustomHtmlOptions
  /** Injected default content-area CSS variables; overrides ContentCssVariables defaults */
  defaultContentCssVariables?: Map<string, string> | Record<string, string>
  storage?: IKVStorage
  rendererServices?: FlowRendererServices
}

type ResolvedHtmlParserServices = Awaited<ReturnType<typeof resolveHtmlParserServices>>

export type FlowParserServices = Omit<ResolvedHtmlParserServices, 'fileDecrypter' | 'fileProvider'> & {
  fileDecrypter: IFileDecrypter
  fileProvider: IFileProvider
}

type FlowParserFactory = (
  services: FlowParserServices,
  url: string,
  extension: string,
  parserOptions: ReturnType<typeof createHtmlParserOptions>,
  hooks: HtmlParserHooks,
) => Promise<IFileParser>

const toFlowParserServices = (services: ResolvedHtmlParserServices): FlowParserServices => ({
  ...services,
  fileDecrypter: services.fileDecrypter as IFileDecrypter,
  fileProvider: services.fileProvider as IFileProvider,
})

/**
 * Prepare the shared flow reader, then bind only these extensions' file parser on the host.
 */
export const registerFlowFileParser = async (
  host: MediaTypeHost,
  options: FlowFileParserOptions,
  resolveExtensions: (htmlOptions: CustomHtmlOptions) => readonly string[],
  createParser: FlowParserFactory,
): Promise<PreparedFlowMedia> => {
  const prepared = await prepareFlowMedia(host, options.storage)
  const htmlOptions = Object.assign(prepared.htmlOptions, options.htmlOptions)
  const defaultContentCssVariables = options.defaultContentCssVariables ?? prepared.defaultContentCssVariables
  const claimed = claimHostExtensions(host, resolveExtensions(htmlOptions))
  if (claimed.length > 0) {
    const parserOptions = createHtmlParserOptions(htmlOptions)
    const hooks: HtmlParserHooks = {
      contentNormalizer: options.contentNormalizer,
      symbolMeasure: options.symbolMeasure,
    }
    host.mediaTypeRegistry.register(
      claimed,
      async (url, extension) => {
        const services = toFlowParserServices(await resolveHtmlParserServices(host))
        return createParser(services, url, extension, parserOptions, hooks)
      },
      async (owner, fileParser, readerContainer) =>
        createHtmlRenderer(owner, fileParser, readerContainer, htmlOptions, {
          defaultContentCssVariables,
          storage: options.storage,
          rendererServices: options.rendererServices,
        }),
    )
  }
  return {
    htmlOptions,
    defaultContentCssVariables,
    contentTextColorAlpha: prepared.contentTextColorAlpha,
  }
}
