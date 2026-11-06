import type { Reader } from '@foxycape/core/kernal'
import { registerReaderInteraction } from '@/components/reader-chrome/interaction/registry'
import { registerHtmlCitationGoto } from '@/mediaTypes/html/citation/registerHtmlCitation'
import { registerHtmlFormatSettings } from '@/mediaTypes/html/format/registerHtmlFormatSettings'
import { registerHtmlMarker } from '@/mediaTypes/html/marker/registerHtmlMarker'
import { registerHtmlMarkToolbarMedia } from '@/mediaTypes/html/marker/registerHtmlMarkToolbarMedia'
import { registerHtmlTranslateMarker } from '@/mediaTypes/html/translate/registerHtmlTranslateMarker'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'

let registered = false

export const registerHtmlInteraction = () => {
  if (registered) {
    return
  }
  registered = true
  registerHtmlMarker()
  registerHtmlTranslateMarker()
  registerHtmlMarkToolbarMedia()
  registerHtmlCitationGoto()
  registerHtmlFormatSettings()
  registerReaderInteraction({
    supports: (reader: Reader) => isHtmlRenderer(reader.getRenderer()),
    load: () => import('./index.vue'),
  })
}
