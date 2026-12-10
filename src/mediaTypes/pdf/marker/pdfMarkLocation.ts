import type { FixedContentRange } from '@foxycape/core/kernal/ContentRange'
import { injectCssContent } from '@foxycape/core/kernal/html/injector'
import type { Mark } from '@/services/mark/Mark'
import { getFixedContentRange } from '@/services/mark/Mark'
import { MARK_HIGHLIGHT_ID_ATTR } from '@/services/mark/MarkConstants'
import {
  ensureOverlayLayer,
  paintRects,
  removeOverlaysById,
} from '@/services/mark/overlay'
import {
  PDF_MARK_LAYER_CLASS,
  PDF_MARK_MASK_CLASS,
  PDF_PAGE_RELATIVE_CLASS,
} from './PdfMarkConstants'
import type { IPdfDocument } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfDocument'
import type { IPdfRenderer } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfRenderer'
import {
  getPageLayoutRef,
  scaleGeometryCoords,
  selectionToFixedContentRange,
} from '@foxycape/core/mediaTypes/pdf/shared/geometry/selectionToFixedContentRange'

import {
  PDF_GOTO_ANIMATION_CSS,
  PDF_GOTO_ANIMATION_STYLE_ID,
  playGotoHighlightAnimation,
  waitForPageRendered,
} from './PdfGotoAnimation'


export const getPdfDocByPageNumber = (
  renderer: IPdfRenderer,
  pageNumber: number,
): IPdfDocument | undefined => renderer.getDocuments().find((doc) => doc.pageNumber === pageNumber)

export const selectionToPdfContentRange = (
  renderer: IPdfRenderer,
  range: Range,
): FixedContentRange | null =>
  selectionToFixedContentRange(range, (pageNumber) => {
    const doc = getPdfDocByPageNumber(renderer, pageNumber)
    const pageEl = doc?.getContentContainer() ?? renderer.getPageView(pageNumber)?.div
    if (!pageEl) {
      return undefined
    }
    const layout = getPageLayoutRef(pageEl)
    if (!layout) {
      return undefined
    }
    const rotation = doc?.getPageGeometry()?.rotation ?? 0
    return { ...layout, rotation }
  })

export const computePdfMarkProgress = (
  renderer: IPdfRenderer,
  mark: Pick<Mark, 'pageNumber' | 'contentRange'>,
): number | undefined => {
  const pageNumber = mark.pageNumber ?? getFixedContentRange(mark as Mark)?.geometries[0]?.pageNumber
  const total = renderer.numberOfPages
  if (!pageNumber || total <= 0) {
    return undefined
  }
  return pageNumber / total
}

export const applyPdfNavMeta = async (renderer: IPdfRenderer, mark: Mark, range?: Range) => {
  const pageNumber = mark.pageNumber ?? getFixedContentRange(mark)?.geometries[0]?.pageNumber
  if (!pageNumber) {
    return
  }
  const doc = getPdfDocByPageNumber(renderer, pageNumber)
  const startElement = range
    ? range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element)
      : range.startContainer.parentElement
    : undefined
  if (doc) {
    const navPoint = await renderer.navPointProvider.getNavPoint(
      doc.url,
      startElement ?? pageNumber,
      'char',
    )
    if (navPoint) {
      mark.navUrl = navPoint.url || undefined
      mark.navTitle = navPoint.title || undefined
    }
  }
  mark.pdfDest = renderer.buildDest(pageNumber, 'current') || undefined
}

export const hydratePdfMarkLocation = async (renderer: IPdfRenderer, mark: Mark, range?: Range) => {
  const pageNumber = mark.pageNumber ?? getFixedContentRange(mark)?.geometries[0]?.pageNumber
  if (pageNumber != null) {
    mark.pageNumber = pageNumber
    if (!mark.url) {
      mark.url = String(pageNumber)
    }
  }
  mark.progress = computePdfMarkProgress(renderer, mark)
  await applyPdfNavMeta(renderer, mark, range)
}

export const scrollPdfElementIntoView = (renderer: IPdfRenderer, target: Element | undefined) => {
  if (!target) {
    return
  }
  const scrollElement = renderer.getScrollElement()
  if (!scrollElement) {
    return
  }
  const owner = renderer.owner
  const headerOffset = owner.options.redirectPositionOffset
  const targetRect = target.getBoundingClientRect()
  const scrollRect = scrollElement.getBoundingClientRect()
  scrollElement.scrollBy(0, targetRect.top - headerOffset - scrollRect.top)
}

/** Jump to a mark's page without painting a highlight overlay. */
export const gotoPdfContentLocation = async (
  renderer: IPdfRenderer,
  mark: Pick<Mark, 'pageNumber' | 'contentRange'>,
) => {
  const pageNumber =
    mark.pageNumber || getFixedContentRange(mark as Mark)?.geometries[0]?.pageNumber
  if (!pageNumber) {
    return
  }
  renderer.setCurrentPage(pageNumber, false)
  await waitForPageRendered(renderer, pageNumber)
  const doc = getPdfDocByPageNumber(renderer, pageNumber)
  const pageEl = doc?.getContentContainer() ?? renderer.getPageView(pageNumber)?.div
  if (pageEl) {
    scrollPdfElementIntoView(renderer, pageEl)
  }
}

const TRANSLATE_GOTO_OVERLAY_PREFIX = 'translate-goto:'

const injectPdfGotoAnimationCss = (doc: Document) => {
  injectCssContent(doc, PDF_GOTO_ANIMATION_CSS, true, PDF_GOTO_ANIMATION_STYLE_ID)
}

/** Pulse the original quote after jumping, without leaving a highlight. */
export const playPdfContentRangeGotoAnimation = (
  renderer: IPdfRenderer,
  mark: Pick<Mark, 'markId' | 'pageNumber' | 'contentRange'>,
  options?: { scroll?: boolean },
): boolean => {
  const fixed = getFixedContentRange(mark as Mark)
  const pageNumber = mark.pageNumber || fixed?.geometries[0]?.pageNumber
  if (!pageNumber || !fixed) {
    return false
  }
  const doc = getPdfDocByPageNumber(renderer, pageNumber)
  const pageEl = doc?.getContentContainer() ?? renderer.getPageView(pageNumber)?.div
  if (!pageEl) {
    return false
  }
  const pageGeometry = doc?.getPageGeometry()
  if (!pageGeometry) {
    return false
  }
  injectPdfGotoAnimationCss(pageEl.ownerDocument)
  const overlayId = `${TRANSLATE_GOTO_OVERLAY_PREFIX}${mark.markId}`
  removeOverlaysById(pageEl, [overlayId], MARK_HIGHLIGHT_ID_ATTR)
  const layer = ensureOverlayLayer(pageEl, PDF_MARK_LAYER_CLASS, {
    relativeClass: PDF_PAGE_RELATIVE_CLASS,
  })
  const displayWidth = pageEl.clientWidth || pageGeometry.displayWidth || pageGeometry.pageRect.width
  const displayHeight =
    pageEl.clientHeight || pageGeometry.displayHeight || pageGeometry.pageRect.height
  const currentRotation = pageGeometry.rotation ?? 0
  const rects = fixed.geometries
    .filter((geometry) => geometry.pageNumber === pageNumber)
    .map((geometry) => scaleGeometryCoords(geometry, displayWidth, displayHeight, currentRotation))
    .filter((rect) => rect.width > 0 && rect.height > 0)
  if (rects.length === 0) {
    return false
  }
  paintRects(layer, rects, {
    id: overlayId,
    className: PDF_MARK_MASK_CLASS,
    idAttr: MARK_HIGHLIGHT_ID_ATTR,
  })
  const masks = Array.from(
    pageEl.querySelectorAll(`[${MARK_HIGHLIGHT_ID_ATTR}="${CSS.escape(overlayId)}"]`),
  )
  if (options?.scroll !== false && masks[0] instanceof HTMLElement) {
    scrollPdfElementIntoView(renderer, masks[0])
  }
  playGotoHighlightAnimation(masks, { removeElements: true })
  return true
}

/** Highlight a live PDF range after a jump; fall back to pulsing the anchor element. */
export const playPdfRangeGotoAnimation = (
  renderer: IPdfRenderer,
  input: {
    markId: string
    pageNumber: number
    range?: Range | null
    fallback?: Element
    scroll?: boolean
  },
) => {
  const contentRange = input.range ? selectionToPdfContentRange(renderer, input.range) : null
  if (
    contentRange &&
    playPdfContentRangeGotoAnimation(
      renderer,
      {
        markId: input.markId,
        pageNumber: input.pageNumber,
        contentRange,
      },
      { scroll: input.scroll },
    )
  ) {
    return
  }
  if (!input.fallback) {
    return
  }
  if (input.scroll !== false) {
    scrollPdfElementIntoView(renderer, input.fallback)
  }
  injectPdfGotoAnimationCss(input.fallback.ownerDocument)
  playGotoHighlightAnimation([input.fallback])
}
