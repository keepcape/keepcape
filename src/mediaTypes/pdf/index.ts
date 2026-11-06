import { PdfOptions } from '@foxycape/core/mediaTypes/pdf/PdfOptions'
import { getHostService, type MediaTypeHost } from '../MediaTypeHost'
import { PDF_EXTENSIONS } from './catalog'
import { applyHandheldPdfDecodeLimits, CustomPdfOptions } from './CustomPdfOptions'
import { registerPdfSearcher } from './search/registerPdfSearcher'
import { registerPdfTextBuilder } from './text/registerPdfTextBuilder'
import { registerPdfTtsTextProvider } from './text/registerPdfTtsTextProvider'
import { registerPdfInteraction } from './interaction/registerPdfInteraction'
import type { IKVStorage } from '@/storage/IKVStorage'
import { registerStoredThemeAlpha } from '@/theme/apply-stored-theme'
import { applyPdfFormat, PdfFormatStore } from './format/pdfFormat'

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

  registerPdfTextBuilder()
  registerPdfSearcher()
  registerPdfTtsTextProvider()
  registerPdfInteraction()
  registerPdfThemeAlpha()
  const stored = config.storage ? await new PdfFormatStore(config.storage).getPdf() : undefined
  const pdfOptions = applyPdfFormat(stored)
  if (config.pdfOptions) {
    Object.assign(pdfOptions, config.pdfOptions)
  }
  if (pdfOptions.showPasswordPrompt == null) {
    pdfOptions.showPasswordPrompt = true
  }
  const documentInitParametersCallback = pdfOptions.documentInitParametersCallback
  pdfOptions.documentInitParametersCallback = (documentInitParameters) => {
    applyHandheldPdfDecodeLimits(documentInitParameters)
    documentInitParametersCallback?.(documentInitParameters)
  }

  host.mediaTypeRegistry.register(
    [...PDF_EXTENSIONS],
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
