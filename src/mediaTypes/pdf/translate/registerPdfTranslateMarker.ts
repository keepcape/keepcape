import { isPdfRenderer } from '@/mediaTypes/pdf/isPdfRenderer'
import { registerTranslateMarkerFactory } from '@/services/translator/createTranslateMarker'
import { PdfTranslateMarker } from './PdfTranslateMarker'

let registered = false

export const registerPdfTranslateMarker = () => {
  if (registered) {
    return
  }
  registered = true
  registerTranslateMarkerFactory(({ reader, storage, owner }) => {
    const renderer = reader.getRenderer()
    if (!isPdfRenderer(renderer)) {
      return null
    }
    return new PdfTranslateMarker(renderer, storage, owner)
  })
}
