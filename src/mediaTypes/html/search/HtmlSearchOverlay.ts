import { MARK_HIGHLIGHT_ID_ATTR } from '@/services/mark/MarkConstants'

export const HTML_SEARCH_LAYER_CLASS = 'keepcape-html-search-layer'
export const HTML_SEARCH_HIT_CLASS = 'keepcape-html-search-hit'
export const HTML_SEARCH_HIT_ACTIVE_CLASS = 'keepcape-html-search-hit-active'
export const HTML_SEARCH_STYLE_ELEMENT_ID = 'keepcape-html-search-styles'

export const HTML_SEARCH_STYLES = [
  `.${HTML_SEARCH_LAYER_CLASS}{position:fixed;left:0;top:0;pointer-events:none;z-index:4;overflow:visible;column-span:all;contain:layout style;}`,
  `.${HTML_SEARCH_HIT_CLASS}{position:absolute !important;pointer-events:none !important;box-sizing:content-box !important;border:0 !important;margin-block:0 !important;padding-block:2px !important;background:rgba(255,212,0,0.45);border-radius:2px;}`,
  `.${HTML_SEARCH_HIT_ACTIVE_CLASS}{background:rgba(255,140,0,0.65);}`,
].join('')

export const clearActiveSearchHits = (root: ParentNode) => {
  root.querySelectorAll(`.${HTML_SEARCH_HIT_ACTIVE_CLASS}`).forEach((node) => {
    node.classList.remove(HTML_SEARCH_HIT_ACTIVE_CLASS)
  })
}

export const setSearchHitActive = (
  root: ParentNode,
  hitId: string,
  scrollIntoView?: (el: Element) => void,
): boolean => {
  clearActiveSearchHits(root)
  const nodes = root.querySelectorAll(`[${MARK_HIGHLIGHT_ID_ATTR}="${CSS.escape(hitId)}"]`)
  nodes.forEach((node) => node.classList.add(HTML_SEARCH_HIT_ACTIVE_CLASS))
  const first = nodes[0]
  if (first && scrollIntoView) {
    scrollIntoView(first)
  }
  return nodes.length > 0
}
