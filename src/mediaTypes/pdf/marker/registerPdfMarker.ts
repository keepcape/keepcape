import { registerMarkerFactory } from '@/mark/createMarker'
import { isPdfRenderer } from '@/mediaTypes/pdf/isPdfRenderer'

let registered = false

export const registerPdfMarker = () => {
  if (registered) {
    return
  }
  registered = true
  registerMarkerFactory(async ({ reader, storage, account }) => {
    const renderer = reader.getRenderer()
    if (!isPdfRenderer(renderer)) {
      return null
    }
    const { PdfMarker } = await import('./PdfMarker')
    return new PdfMarker(renderer, storage, account)
  })
}
