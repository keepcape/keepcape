import { registerTextTranslatorFactory } from '@/fulltext-translate/createTextTranslator'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'
import { HtmlTextTranslator } from './HtmlTextTranslator'

let registered = false

export const registerHtmlTextTranslator = () => {
  if (registered) {
    return
  }
  registered = true
  registerTextTranslatorFactory({
    supports: (reader) => isHtmlRenderer(reader.getRenderer()),
    create: (reader, getPrefs, runtime) => new HtmlTextTranslator(reader, getPrefs, runtime),
  })
}
