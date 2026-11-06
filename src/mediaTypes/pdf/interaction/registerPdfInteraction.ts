import type { Reader } from '@foxycape/core/kernal'
import { registerReaderInteraction } from '@/components/reader-chrome/interaction/registry'
import { registerPdfCitationGoto } from '@/mediaTypes/pdf/citation/registerPdfCitation'
import { registerPdfFormatSettings } from '@/mediaTypes/pdf/format/registerPdfFormatSettings'
import { registerPdfMarker } from '@/mediaTypes/pdf/marker/registerPdfMarker'
import { registerPdfMarkToolbarMedia } from '@/mediaTypes/pdf/marker/registerPdfMarkToolbarMedia'
import { registerPdfTranslateMarker } from '@/mediaTypes/pdf/translate/registerPdfTranslateMarker'
import { isPdfRenderer } from '@/mediaTypes/pdf/isPdfRenderer'

let registered = false

export const registerPdfInteraction = () => {
  if (registered) {
    return
  }
  registered = true
  registerPdfMarker()
  registerPdfTranslateMarker()
  registerPdfMarkToolbarMedia()
  registerPdfCitationGoto()
  registerPdfFormatSettings()
  registerReaderInteraction({
    supports: (reader: Reader) => isPdfRenderer(reader.getRenderer()),
    load: () => import('./index.vue'),
  })
}
