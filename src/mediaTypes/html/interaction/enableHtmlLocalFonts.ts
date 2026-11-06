import { EventNames, type Reader } from '@foxycape/core/kernal'
import { asCustomHtmlOptions } from '@/mediaTypes/html/CustomHtmlOptions'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'

export const enableHtmlLocalFonts = (reader: Reader, enabled: boolean) => {
  const renderer = reader.getRenderer()
  if (!renderer || !isHtmlRenderer(renderer)) {
    return
  }
  asCustomHtmlOptions(renderer.htmlOptions).enableLocalFonts = enabled
  reader.events.emit(EventNames.OptionsChange, 'enableLocalFonts')
}
