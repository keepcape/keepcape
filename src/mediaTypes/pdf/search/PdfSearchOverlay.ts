import {
  MARK_HIGHLIGHT_ID_ATTR,
  MARK_TYPE_ATTR,
} from '@/services/mark/MarkConstants'
import {
  ensureOverlayLayer,
  paintRects,
  removeOverlayLayers,
} from '@/services/mark/overlay'
import {
  PDF_SEARCH_HIT_ACTIVE_CLASS,
  PDF_SEARCH_HIT_CLASS,
  PDF_SEARCH_LAYER_CLASS,
} from '@/mediaTypes/pdf/highlighter/PdfHighlightConstants'
import { PDF_PAGE_RELATIVE_CLASS } from '@/mediaTypes/pdf/marker/PdfMarkConstants'
import type { IPdfDocument } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfDocument'
import { SEARCH_TYPE } from '@/services/search/types'
import type { PdfSearchMatch, SearchRect } from './types'

export {
  PDF_SEARCH_HIT_ACTIVE_CLASS,
  PDF_SEARCH_HIT_CLASS,
  PDF_SEARCH_LAYER_CLASS,
}

export const PDF_SEARCH_STYLES = [
  '.keepcape-pdf-page--relative{position:relative;}',
  `.${PDF_SEARCH_LAYER_CLASS}{position:absolute;left:0;top:0;pointer-events:none;z-index:3;}`,
  `.${PDF_SEARCH_HIT_CLASS}{position:absolute;background:rgba(255,212,0,0.45);border-radius:2px;mix-blend-mode:multiply;}`,
  `.${PDF_SEARCH_HIT_ACTIVE_CLASS}{background:rgba(255,140,0,0.65);}`,
].join('')

const ensureSearchLayer = (pageEl: HTMLElement): HTMLElement =>
  ensureOverlayLayer(pageEl, PDF_SEARCH_LAYER_CLASS, {
    relativeClass: PDF_PAGE_RELATIVE_CLASS,
  })

export const removeAllSearchOverlays = (root: ParentNode) => {
  removeOverlayLayers(root, PDF_SEARCH_LAYER_CLASS)
}

export const clearActiveSearchHits = (root: ParentNode) => {
  root.querySelectorAll(`.${PDF_SEARCH_HIT_ACTIVE_CLASS}`).forEach((node) => {
    node.classList.remove(PDF_SEARCH_HIT_ACTIVE_CLASS)
  })
}

export const paintSearchHitOnPage = (
  doc: IPdfDocument,
  match: PdfSearchMatch,
  rects: SearchRect[],
  isActive: boolean,
) => {
  const pageEl = doc.getContentContainer()
  if (!pageEl || rects.length === 0) {
    return
  }
  const layer = ensureSearchLayer(pageEl)
  paintRects(layer, rects, {
    id: match.id,
    className: isActive
      ? `${PDF_SEARCH_HIT_CLASS} ${PDF_SEARCH_HIT_ACTIVE_CLASS}`
      : PDF_SEARCH_HIT_CLASS,
    idAttr: MARK_HIGHLIGHT_ID_ATTR,
    attrs: {
      [MARK_TYPE_ATTR]: SEARCH_TYPE,
    },
  })
}

export const setSearchHitActive = (
  root: ParentNode,
  hitId: string,
  scrollIntoView?: (el: Element) => void,
) => {
  clearActiveSearchHits(root)
  const nodes = root.querySelectorAll(`[${MARK_HIGHLIGHT_ID_ATTR}="${CSS.escape(hitId)}"]`)
  nodes.forEach((node) => node.classList.add(PDF_SEARCH_HIT_ACTIVE_CLASS))
  const first = nodes[0]
  if (first && scrollIntoView) {
    scrollIntoView(first)
  }
}
