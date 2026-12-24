import { registerHtmlCitationGoto } from '@/mediaTypes/html/citation/registerHtmlCitation'
import { registerHtmlFormatSettings } from '@/mediaTypes/html/format/registerHtmlFormatSettings'
import { registerHtmlMarker } from '@/mediaTypes/html/marker/registerHtmlMarker'
import { registerHtmlMarkToolbarMedia } from '@/mediaTypes/html/marker/registerHtmlMarkToolbarMedia'
import { registerHtmlTranslateMarker } from '@/mediaTypes/html/translate/registerHtmlTranslateMarker'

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
}
