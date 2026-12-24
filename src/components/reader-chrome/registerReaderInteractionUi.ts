import type { Reader } from '@foxycape/core/kernal'
import { registerReaderInteraction } from '@/reader-api/interaction/registry'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'
import { isPdfRenderer } from '@/mediaTypes/pdf/isPdfRenderer'

let registered = false

export const registerReaderInteractionUi = () => {
  if (registered) {
    return
  }
  registered = true
  registerReaderInteraction({
    supports: (reader: Reader) => isHtmlRenderer(reader.getRenderer()),
    load: () => import('@/components/html-interaction/index.vue'),
  })
  registerReaderInteraction({
    supports: (reader: Reader) => isPdfRenderer(reader.getRenderer()),
    load: () => import('@/components/pdf-interaction/index.vue'),
  })
}
