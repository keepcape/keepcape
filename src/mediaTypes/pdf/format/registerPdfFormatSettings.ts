import { isCustomPdfRenderer } from '@/mediaTypes/pdf/CustomPdfRenderer'
import { isPdfRenderer } from '@/mediaTypes/pdf/isPdfRenderer'
import { registerFormatSettingsPersister } from '@/storage/bindFormatSettings'
import { asReaderThemeProvider } from '@/theme'
import { PdfFormatStore, type PdfFormatRecord } from './pdfFormat'

let registered = false

export const registerPdfFormatSettings = () => {
  if (registered) {
    return
  }
  registered = true
  registerFormatSettingsPersister({
    supports: (reader) => isPdfRenderer(reader.getRenderer()),
    shouldPersistLayout: (_reader, payload) =>
      !!payload && ('scrollMode' in payload || 'spreadMode' in payload),
    persist: async (reader, storage) => {
      const renderer = reader.getRenderer()
      if (!isPdfRenderer(renderer)) {
        return
      }
      const provider = asReaderThemeProvider(await reader.services.get('themeProvider'))
      const options = isCustomPdfRenderer(renderer)
        ? renderer.getCustomOptions()
        : renderer.pdfOptions
      const contentTextColorAlpha = isCustomPdfRenderer(renderer)
        ? renderer.getCustomOptions().contentTextColorAlpha
        : provider?.getContentTextColorAlpha()
      const snapshot: PdfFormatRecord = {
        enableViewPdfImages:
          'enableViewPdfImages' in options ? !!options.enableViewPdfImages : undefined,
        enableViewWholePagePdfImages:
          'enableViewWholePagePdfImages' in options
            ? !!options.enableViewWholePagePdfImages
            : undefined,
        enablePdfThemeColorRemap:
          'enablePdfThemeColorRemap' in options ? !!options.enablePdfThemeColorRemap : undefined,
        removeHorizonalMargin: !!options.removeHorizonalMargin,
        scrollMode: renderer.layout.scrollMode,
        spreadMode: renderer.layout.spreadMode,
        contentTextColorAlpha: contentTextColorAlpha ?? provider?.getContentTextColorAlpha(),
      }
      await new PdfFormatStore(storage).savePdf(snapshot)
    },
  })
}
