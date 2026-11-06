import type { Reader } from '@foxycape/core/kernal'
import type { IPdfDocument } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfDocument'
import { isPdfRenderer } from '@/mediaTypes/pdf/isPdfRenderer'
import { isTouchUi } from '@/components/reader-chrome/touchUi'
import type { ReaderClickFormat } from '@/components/reader-chrome/interaction/readerClickFormat'

type PdfImageOpener = {
  tryOpenImageFromEvent: (event: MouseEvent, doc?: IPdfDocument) => Promise<boolean>
}

const hasPdfImageOpener = (value: unknown): value is PdfImageOpener =>
  !!value && typeof (value as PdfImageOpener).tryOpenImageFromEvent === 'function'

export const createPdfClickFormat = (reader: Reader): ReaderClickFormat => {
  const renderer = reader.getRenderer()
  const pdfRenderer = isPdfRenderer(renderer) ? renderer : undefined

  return {
    isPageFlipMode: () => false,
    contentDocuments: () => [],
    pageNumber: (doc) => (doc as IPdfDocument | undefined)?.pageNumber,
    allowMenuToggleWithoutDocument: false,
    isContentContainerTarget: () => false,
    onEdgeTap: () => {},
    handleContentClick: async (event, doc, _chrome, hideFloatMenus) => {
      if (!isTouchUi() || !pdfRenderer || !hasPdfImageOpener(pdfRenderer)) {
        return false
      }
      const opened = await pdfRenderer.tryOpenImageFromEvent(event, doc as IPdfDocument | undefined)
      if (!opened) {
        return false
      }
      hideFloatMenus()
      return true
    },
    dispose: () => {},
  }
}
