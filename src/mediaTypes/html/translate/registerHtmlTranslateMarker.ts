import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'
import { registerTranslateMarkerFactory } from '@/mediaTypes/translate/createTranslateMarker'
import { HtmlTranslateMarker } from './HtmlTranslateMarker'

let registered = false

export const registerHtmlTranslateMarker = () => {
  if (registered) {
    return
  }
  registered = true
  registerTranslateMarkerFactory(({ reader, storage, account }) => {
    const renderer = reader.getRenderer()
    if (!isHtmlRenderer(renderer)) {
      return null
    }
    return new HtmlTranslateMarker(renderer, storage, account)
  })
}
