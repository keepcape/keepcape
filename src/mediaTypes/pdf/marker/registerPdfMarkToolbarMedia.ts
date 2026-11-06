import { createPdfMarkToolbarMedia } from './createPdfMarkToolbarMedia'
import { registerMarkToolbarMediaFactory } from '@/components/reader-chrome/mark/media/createMarkToolbarMedia'
import { isPdfRenderer } from '@/mediaTypes/pdf/isPdfRenderer'

let registered = false

export const registerPdfMarkToolbarMedia = () => {
  if (registered) {
    return
  }
  registered = true
  registerMarkToolbarMediaFactory((reader) => {
    const renderer = reader.getRenderer()
    if (!isPdfRenderer(renderer)) {
      return null
    }
    return createPdfMarkToolbarMedia(() => {
      const current = reader.getRenderer()
      return isPdfRenderer(current) ? current : undefined
    })
  })
}
