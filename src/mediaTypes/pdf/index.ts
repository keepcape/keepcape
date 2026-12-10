import { EventNames } from '@foxycape/core/kernal'
import { PdfOptions } from '@foxycape/core/mediaTypes/pdf/PdfOptions'
import { getHostContext, hasHostContext } from '@/hostContext'
import type { IKVStorage } from '@/storage/IKVStorage'
import { SpineTextsFileStore } from '@/services/texts/SpineTextsFileStore'
import { registerStoredThemeAlpha } from '@/theme/apply-stored-theme'
import { claimHostExtensions } from '../claimHostExtensions'
import { getHostService, isReaderMediaHost, type MediaTypeHost } from '../MediaTypeHost'
import { PDF_EXTENSIONS } from './catalog'
import { applyHandheldPdfDecodeLimits, CustomPdfOptions } from './CustomPdfOptions'
import { applyPdfFormat, PdfFormatStore } from './format/pdfFormat'
import { registerPdfInteraction } from './interaction/registerPdfInteraction'
import { registerPdfSearcher } from './search/registerPdfSearcher'
import { registerPdfTextBuilder } from './text/registerPdfTextBuilder'
import { registerPdfTtsTextProvider } from './text/registerPdfTtsTextProvider'

let themeAlphaRegistered = false

const registerPdfThemeAlpha = () => {
  if (themeAlphaRegistered) {
    return
  }
  themeAlphaRegistered = true
  registerStoredThemeAlpha({
    supports: (extension) => (extension ?? '').toLowerCase().replace(/^\./, '') === 'pdf',
    readAlpha: async (storage) => {
      const record = await new PdfFormatStore(storage).getPdf()
      return record?.contentTextColorAlpha
    },
  })
}

export type RegisterPdfMediaTypeOptions = {
  pdfOptions?: Partial<CustomPdfOptions> | PdfOptions
  storage?: IKVStorage
  /** When omitted, a Reader prompts and a headless loader does not. */
  promptPdfPassword?: boolean
  baseUrl?: string
}

const passwordPromptBound = new WeakSet<MediaTypeHost>()

const joinAssetUrl = (baseUrl: string, path: string) => {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  return `${normalizedBase}${path.replace(/^\//, '')}`
}

const bindPdfPasswordPrompt = (host: MediaTypeHost) => {
  if (passwordPromptBound.has(host)) {
    return
  }
  passwordPromptBound.add(host)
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

const ensurePdfCapabilities = () => {
  if (hasHostContext()) {
    const context = getHostContext()
    registerPdfTextBuilder(
      new SpineTextsFileStore(context.fileVisitor, async (simpleId) => {
        const ownerId = await context.owner.getOwnerId()
        const row = await context.storage.resource.getBySimpleId(ownerId, simpleId)
        return row != null
      }),
    )
  } else {
    registerPdfTextBuilder()
  }
  registerPdfSearcher()
  registerPdfTtsTextProvider()
  registerPdfInteraction()
  registerPdfThemeAlpha()
}

/**
 * Register the PDF media type (parser + CustomPdfRenderer).
 * Parser, renderer, and pdf.js worker are loaded on first PDF open.
 * Loads the shared PDF format record when storage is provided.
 */
export const registerPdfMediaType = async (
  host: MediaTypeHost,
  options: CustomPdfOptions | PdfOptions | RegisterPdfMediaTypeOptions = {},
) => {
  const config: RegisterPdfMediaTypeOptions =
    options instanceof PdfOptions || options instanceof CustomPdfOptions
      ? { pdfOptions: options }
      : options

  ensurePdfCapabilities()
  const storage = config.storage ?? (hasHostContext() ? getHostContext().storage.kv : undefined)
  const stored = storage ? await new PdfFormatStore(storage).getPdf() : undefined
  const pdfOptions = applyPdfFormat(stored)
  if (config.pdfOptions) {
    Object.assign(pdfOptions, config.pdfOptions)
  }
  const baseUrl = config.baseUrl ?? (hasHostContext() ? getHostContext().baseUrl : undefined)
  if (baseUrl) {
    pdfOptions.cMapUrl = joinAssetUrl(baseUrl, 'pdfjs/cmaps/')
    pdfOptions.standardFontDataUrl = joinAssetUrl(baseUrl, 'pdfjs/standard_fonts/')
    pdfOptions.wasmUrl = joinAssetUrl(baseUrl, 'pdfjs/wasm/')
    pdfOptions.iccUrl = joinAssetUrl(baseUrl, 'pdfjs/iccs/')
  }
  const shouldPromptPassword = config.promptPdfPassword ?? isReaderMediaHost(host)
  if (!shouldPromptPassword) {
    pdfOptions.showPasswordPrompt = false
  } else if (pdfOptions.showPasswordPrompt == null) {
    pdfOptions.showPasswordPrompt = true
  }
  if (shouldPromptPassword) {
    bindPdfPasswordPrompt(host)
  }
  const documentInitParametersCallback = pdfOptions.documentInitParametersCallback
  pdfOptions.documentInitParametersCallback = (documentInitParameters) => {
    applyHandheldPdfDecodeLimits(documentInitParameters)
    documentInitParametersCallback?.(documentInitParameters)
  }

  const claimed = claimHostExtensions(host, PDF_EXTENSIONS)
  if (claimed.length === 0) {
    return pdfOptions
  }

  host.mediaTypeRegistry.register(
    claimed,
    async (url, extension) => {
      const fileUrlParser = await getHostService(host, 'fileUrlParser', true)
      const httpClient = await getHostService(host, 'httpClient', true)
      const fileDecrypter = await getHostService(host, 'fileDecrypter', false)
      const fileProvider = await getHostService(host, 'fileProvider', false)
      const context = host.context

      if (!fileUrlParser || !httpClient || !context) {
        throw new Error('Keepcape PDF: required parser services are unavailable')
      }

      const [{ CustomPdfFileParser }, { ensurePdfWebWorker }] = await Promise.all([
        import('./fileParser/CustomPdfFileParser'),
        import('@foxycape/core/mediaTypes/pdf/ensurePdfWebWorker'),
      ])
      await ensurePdfWebWorker()

      return new CustomPdfFileParser(
        fileDecrypter,
        fileProvider,
        fileUrlParser,
        httpClient,
        host.events,
        host.locale,
        context,
        url,
        extension,
        {
          cMapUrl: pdfOptions.cMapUrl,
          standardFontDataUrl: pdfOptions.standardFontDataUrl,
          wasmUrl: pdfOptions.wasmUrl,
          iccUrl: pdfOptions.iccUrl,
          showPasswordPrompt: pdfOptions.showPasswordPrompt,
          documentInitParametersCallback: pdfOptions.documentInitParametersCallback,
        },
      )
    },
    async (owner, fileParser, readerContainer) => {
      const { CustomPdfRenderer } = await import('./CustomPdfRenderer')
      return new CustomPdfRenderer(owner, fileParser, readerContainer, pdfOptions)
    },
  )

  return pdfOptions
}

export {
  CustomPdfOptions,
  DEFAULT_PDF_VIEW_PREFERENCES,
  isPdfImagePreviewEnabled,
  type PdfThemeColorRemapMode,
  type PdfViewPreferenceKey,
  type PdfViewPreferencePatch,
  type PdfViewPreferences,
} from './CustomPdfOptions'
