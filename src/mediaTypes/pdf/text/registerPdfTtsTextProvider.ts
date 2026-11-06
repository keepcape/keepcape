import { isPdfRenderer } from '@/mediaTypes/pdf/isPdfRenderer'
import { registerTtsTextProviderFactory } from '@/services/tts/providers/text/getTtsTextProvider'

let registered = false

export const registerPdfTtsTextProvider = () => {
  if (registered) {
    return
  }
  registered = true
  registerTtsTextProviderFactory(async (reader, options) => {
    const renderer = reader.getRenderer()
    if (!isPdfRenderer(renderer)) {
      return null
    }
    const { PdfTtsTextProvider } = await import('./PdfTtsTextProvider')
    return new PdfTtsTextProvider(renderer, options)
  })
}
