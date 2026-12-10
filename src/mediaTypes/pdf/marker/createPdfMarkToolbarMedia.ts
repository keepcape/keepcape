import { getRange, getTextOffsetInElement } from '@foxycape/core/kernal/html/selection'
import type { MarkStyleName } from '@/services/mark/types'
import type { IPdfDocument } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfDocument'
import type { IPdfRenderer } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfRenderer'
import { PdfSelection } from '@foxycape/core/mediaTypes/pdf/shared/selection/PdfSelection'
import type { IPdfSelection } from '@foxycape/core/mediaTypes/pdf/shared/selection/IPdfSelection'
import { pickMarkOverlayAtPoint, queryMarkOverlayElements } from '@/components/reader-chrome/mark/queryMarkOverlayElements'
import type { MarkToolbarMedia } from '@/components/reader-chrome/mark/types'
import { DEFAULT_MARK_COLORS } from './PdfMarkConstants'

const getVisualRange = (doc: Document): Range | null => {
  const strict = getRange(doc, false)
  if (strict) {
    return strict
  }
  const selection = doc.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null
  }
  const range = selection.getRangeAt(0)
  if (!range || range.collapsed) {
    return null
  }
  const rects = range.getClientRects()
  for (let i = 0; i < rects.length; i++) {
    if (rects[i].width > 0.5 && rects[i].height > 0.5) {
      return range
    }
  }
  return null
}

export const createPdfMarkToolbarMedia = (
  getRenderer: () => IPdfRenderer | undefined,
): MarkToolbarMedia => {
  let pdfTextAssistant: IPdfSelection | null = null

  const getPdfTextAssistant = (): IPdfSelection | null => {
    if (pdfTextAssistant) {
      return pdfTextAssistant
    }
    const renderer = getRenderer()
    if (!renderer) {
      return null
    }
    pdfTextAssistant = new PdfSelection(renderer)
    return pdfTextAssistant
  }

  return {
    getHostDocument: () =>
      getRenderer()?.getRendererContainer()?.ownerDocument ?? null,

    getContentDocuments: () => {
      const doc = getRenderer()?.getRendererContainer()?.ownerDocument
      return doc ? [doc] : []
    },

    getActiveRange: () => {
      const ownerDocument = getRenderer()?.getRendererContainer()?.ownerDocument
      return ownerDocument ? getVisualRange(ownerDocument) : null
    },

    getSelectionText: (range) => {
      try {
        const assistant = getPdfTextAssistant()
        return (assistant ? assistant.getText(range) : range.toString()).trim()
      } catch {
        return range.toString().trim()
      }
    },

    isSelectionInContent: (range) => {
      const container = getRenderer()?.getRendererContainer()
      if (!container) {
        return false
      }
      try {
        return (
          container.contains(range.commonAncestorContainer) ||
          container.contains(range.startContainer)
        )
      } catch {
        return false
      }
    },

    getAnchor: ({ range, markId, clientX, clientY }) => {
      if (range) {
        return range
      }
      if (!markId) {
        return null
      }
      const els = queryMarkOverlayElements(
        [getRenderer()?.getRendererContainer()],
        markId,
      )
      if (els.length === 0) {
        return null
      }
      return pickMarkOverlayAtPoint(els, clientX, clientY) ?? els
    },

    getFindMarkTarget: (event, doc) => ({
      element: event.target as Element,
      offsetX: event.offsetX,
      offsetY: event.offsetY,
      clientX: event.clientX,
      clientY: event.clientY,
      pageNumber: (doc as IPdfDocument | undefined)?.pageNumber,
    }),

    getDefaultColor: (styleName: MarkStyleName) =>
      DEFAULT_MARK_COLORS[styleName] || DEFAULT_MARK_COLORS.mark_pen,

    textOffsetInScope: (root, node, offset) => getTextOffsetInElement(root, node, offset),
  }
}
