import { createHtmlMarkToolbarMedia } from './createHtmlMarkToolbarMedia'
import { registerMarkToolbarMediaFactory } from '@/components/reader-chrome/mark/media/createMarkToolbarMedia'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'

let registered = false

export const registerHtmlMarkToolbarMedia = () => {
  if (registered) {
    return
  }
  registered = true
  registerMarkToolbarMediaFactory((reader) => {
    const renderer = reader.getRenderer()
    if (!isHtmlRenderer(renderer)) {
      return null
    }
    return createHtmlMarkToolbarMedia(() => {
      const current = reader.getRenderer()
      return isHtmlRenderer(current) ? current : undefined
    })
  })
}
