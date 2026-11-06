import { isPdfRenderer } from '@/mediaTypes/pdf/isPdfRenderer'
import { registerTranslateMarkerFactory } from '@/mediaTypes/translate/createTranslateMarker'
import { PdfTranslateMarker } from './PdfTranslateMarker'

let registered = false

export const registerPdfTranslateMarker = () => {
  if (registered) {
    return
  }
  registered = true
  registerTranslateMarkerFactory(({ reader, storage, account }) => {
    const renderer = reader.getRenderer()
    if (!isPdfRenderer(renderer)) {
      return null
    }
    return new PdfTranslateMarker(renderer, storage, account)
  })
}
