import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'
import { registerMarkerFactory } from '@/services/mark/createMarker'

let registered = false

export const registerHtmlMarker = () => {
  if (registered) {
    return
  }
  registered = true
  registerMarkerFactory(async ({ reader, storage, owner, resizeImage, collectedImage }) => {
    const renderer = reader.getRenderer()
    if (!isHtmlRenderer(renderer)) {
      return null
    }
    const { HtmlMarker } = await import('./HtmlMarker')
    return new HtmlMarker(renderer, storage, owner, resizeImage, collectedImage)
  })
}
