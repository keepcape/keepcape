import { EventNames } from '@foxycape/core/kernal'
import { CustomHtmlOptions, initializeCustomHtmlOptionDefaults } from './html/CustomHtmlOptions'
import type { IHostContext } from '@/hostContext'
import { registerHtmlMediaType } from './html'
import { registerHtmlFormatCatalog } from './html/catalog'
import { registerEpubMediaType } from './epub'
import { registerEpubFormatCatalog } from './epub/catalog'
import { registerFb2MediaType } from './fb2'
import { registerFb2FormatCatalog } from './fb2/catalog'
import { registerMobiMediaType } from './mobi'
import { registerMobiFormatCatalog } from './mobi/catalog'
import { registerTextMediaType } from './text'
import { registerTextFormatCatalog } from './text/catalog'
import { CustomPdfOptions, registerPdfMediaType } from './pdf'
import { registerPdfFormatCatalog } from './pdf/catalog'
import { initializeCustomPdfOptionDefaults } from './pdf/CustomPdfOptions'
import { isReaderMediaHost, type MediaTypeHost } from './MediaTypeHost'
import { registerFlowTextBuilder } from './html/text/registerFlowTextBuilder'
import { registerPdfTextBuilder } from './pdf/text/registerPdfTextBuilder'
import { SpineTextsFileStore } from '@/services/texts/SpineTextsFileStore'

export type RegisterAllMediaTypesOptions = {
  htmlOptions?: CustomHtmlOptions
  pdfOptions?: CustomPdfOptions
  defaultContentCssVariables?: Map<string, string> | Record<string, string>
  /** Bind the browser password prompt. Defaults to true for Reader hosts. */
  promptPdfPassword?: boolean
}

let formatCatalogReady = false

export const registerFormatCatalog = () => {
  if (formatCatalogReady) {
    return
  }
  formatCatalogReady = true
  registerHtmlFormatCatalog()
  registerEpubFormatCatalog()
  registerFb2FormatCatalog()
  registerMobiFormatCatalog()
  registerTextFormatCatalog()
  registerPdfFormatCatalog()
}

export const initializeMediaTypeDefaults = (deviceType: string) => {
  registerFormatCatalog()
  initializeCustomHtmlOptionDefaults(deviceType)
  initializeCustomPdfOptionDefaults(deviceType)
}

const joinAssetUrl = (baseUrl: string, path: string) => {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  return `${normalizedBase}${path.replace(/^\//, '')}`
}

const bindPdfPasswordPrompt = (host: MediaTypeHost) => {
  host.events.on(
    EventNames.RequirePdfPassword,
    async (
      callback: (password: string | Error) => Promise<void> | void,
      reason: string,
    ) => {
      const password = window.prompt(reason)
      if (password == null) {
        await callback(new Error('password cancelled'))
        return
      }
      await callback(password)
    },
  )
}

export const registerAllMediaTypes = async (
  host: MediaTypeHost,
  context: IHostContext,
  options: RegisterAllMediaTypesOptions = {},
) => {
  const spineTextsFileStore = new SpineTextsFileStore(context.fileVisitor, async (simpleId) => {
    const ownerId = await context.account.getOwnerId()
    const row = await context.storage.resource.getBySimpleId(ownerId, simpleId)
    return row != null
  })
  registerFlowTextBuilder(spineTextsFileStore)
  registerPdfTextBuilder(spineTextsFileStore)

  const html = await registerHtmlMediaType(host, {
    htmlOptions: options.htmlOptions,
    defaultContentCssVariables: options.defaultContentCssVariables,
    storage: context.storage.kv,
  })
  registerEpubMediaType(host, {
    htmlOptions: html.htmlOptions,
    defaultContentCssVariables: html.defaultContentCssVariables,
  })
  registerFb2MediaType(host, {
    htmlOptions: html.htmlOptions,
    defaultContentCssVariables: html.defaultContentCssVariables,
  })
  registerMobiMediaType(host, {
    htmlOptions: html.htmlOptions,
    defaultContentCssVariables: html.defaultContentCssVariables,
  })
  registerTextMediaType(host, {
    htmlOptions: html.htmlOptions,
    defaultContentCssVariables: html.defaultContentCssVariables,
  })

  const pdfOptions: Partial<CustomPdfOptions> = {}
  if (options.pdfOptions) {
    Object.assign(pdfOptions, options.pdfOptions)
  }
  pdfOptions.cMapUrl = joinAssetUrl(context.baseUrl, 'pdfjs/cmaps/')
  pdfOptions.standardFontDataUrl = joinAssetUrl(context.baseUrl, 'pdfjs/standard_fonts/')
  pdfOptions.wasmUrl = joinAssetUrl(context.baseUrl, 'pdfjs/wasm/')
  pdfOptions.iccUrl = joinAssetUrl(context.baseUrl, 'pdfjs/iccs/')
  if (options.promptPdfPassword === false) {
    pdfOptions.showPasswordPrompt = false
  }
  await registerPdfMediaType(host, {
    pdfOptions,
    storage: context.storage.kv,
  })
  const shouldPromptPassword = options.promptPdfPassword ?? isReaderMediaHost(host)
  if (shouldPromptPassword) {
    bindPdfPasswordPrompt(host)
  }

  return html.contentTextColorAlpha
}
