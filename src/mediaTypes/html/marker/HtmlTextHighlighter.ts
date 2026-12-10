import { ElementInitialNumberName, MTTAG } from '@foxycape/core/kernal'
import type { ReflowableAnchor, ReflowableContentRange } from '@foxycape/core/kernal/ContentRange'
import {
  compareTagName,
  getElementByNameAndIndex,
  getElementIndex,
  type ElementLookupOptions,
} from '@foxycape/core/kernal/html/finder'
import { findAncestorMt, resolveIndexedAnchor } from '@/mediaTypes/html/fulltext/indexedAnchor'
import { MARK_HIGHLIGHT_ID_ATTR } from '@/services/mark/MarkConstants'
import { HTML_GOTO_ANIMATION_CLASS, HTML_GOTO_ANIMATION_MS } from './HtmlMarkConstants'

const gotoAnimationUntil = new Map<string, number>()

const rememberGotoAnimation = (elements: Element[]) => {
  const until = performance.now() + HTML_GOTO_ANIMATION_MS
  for (const el of elements) {
    const id = el.getAttribute(MARK_HIGHLIGHT_ID_ATTR)
    if (id) {
      gotoAnimationUntil.set(id, until)
    }
  }
}

/** Remaining delay so a rebuilt overlay continues the same goto pulse instead of restarting. */
export const resolveHtmlGotoAnimationDelayMs = (id: string): number | undefined => {
  const until = gotoAnimationUntil.get(id)
  if (until == null) {
    return undefined
  }
  const remaining = until - performance.now()
  if (remaining <= 0) {
    gotoAnimationUntil.delete(id)
    return undefined
  }
  return remaining - HTML_GOTO_ANIMATION_MS
}

export const htmlMarkRangeLookup: ElementLookupOptions = { ignoreMtDescendants: true }

export type ReflowableRangeOptions = ElementLookupOptions & {
  preferIndexedAnchors?: boolean
}

const resolveAnchorElement = (node: Node): Element | null =>
  node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement

const hasInitialIndex = (el: Element) => !!el.getAttribute(ElementInitialNumberName)?.trim()

const resolveMarkAnchorElement = (node: Node, root: Element): Element | null => {
  const el = resolveAnchorElement(node)
  if (!el) {
    return null
  }
  const mt = findAncestorMt(el)
  if (mt && root.contains(mt)) {
    return compareTagName(el.tagName, MTTAG) ? el : mt
  }
  if (hasInitialIndex(el)) {
    return el
  }
  return resolveIndexedAnchor(el, root) ?? el
}

const collectTextNodesIn = (root: Node) => {
  const nodes: Text[] = []
  const walker = root.ownerDocument
    ? root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    : document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let current = walker.nextNode()
  while (current) {
    if (current.nodeType === Node.TEXT_NODE && current.textContent) {
      nodes.push(current as Text)
    }
    current = walker.nextNode()
  }
  return nodes
}

const offsetWithinElement = (element: Element, node: Node, offset: number) => {
  const texts = collectTextNodesIn(element)
  let total = 0
  for (const text of texts) {
    if (text === node) {
      return total + offset
    }
    if (node.nodeType === Node.ELEMENT_NODE && (node as Element).contains(text)) {
      continue
    }
    total += text.data.length
  }
  if (node.nodeType === Node.ELEMENT_NODE) {
    return Math.min(offset, total)
  }
  return total
}

export const rangeToReflowableContentRange = (
  range: Range,
  root: Element,
  options?: ReflowableRangeOptions,
): ReflowableContentRange | null => {
  const startEl = options?.preferIndexedAnchors
    ? resolveMarkAnchorElement(range.startContainer, root)
    : resolveAnchorElement(range.startContainer)
  const endEl = options?.preferIndexedAnchors
    ? resolveMarkAnchorElement(range.endContainer, root)
    : resolveAnchorElement(range.endContainer)
  if (!startEl || !endEl) {
    return null
  }
  const lookup: ElementLookupOptions | undefined = options?.ignoreMtDescendants
    ? htmlMarkRangeLookup
    : undefined
  const start: ReflowableAnchor = {
    tagName: startEl.tagName,
    tagIndex: getElementIndex(root, startEl, undefined, lookup),
    textOffset: offsetWithinElement(startEl, range.startContainer, range.startOffset),
  }
  const end: ReflowableAnchor = {
    tagName: endEl.tagName,
    tagIndex: getElementIndex(root, endEl, undefined, lookup),
    textOffset: offsetWithinElement(endEl, range.endContainer, range.endOffset),
  }
  return { kind: 'reflowable', start, end }
}

const setCaretFromAnchor = (
  root: Element,
  anchor: ReflowableAnchor,
  options?: ElementLookupOptions,
) => {
  const element = getElementByNameAndIndex(root, anchor.tagName, anchor.tagIndex, options)
  if (!element) {
    return null
  }
  const texts = collectTextNodesIn(element)
  let remaining = Math.max(0, anchor.textOffset)
  for (const text of texts) {
    const length = text.data.length
    if (remaining <= length) {
      return { node: text, offset: remaining }
    }
    remaining -= length
  }
  const last = texts[texts.length - 1]
  if (!last) {
    return { node: element, offset: 0 }
  }
  return { node: last, offset: last.data.length }
}

const isElementWithoutText = (node: Node) =>
  node.nodeType === Node.ELEMENT_NODE && collectTextNodesIn(node).length === 0

export const contentRangeToDomRange = (
  ownerDocument: Document,
  root: Element,
  contentRange: ReflowableContentRange,
  options?: ElementLookupOptions,
): Range | null => {
  const start = setCaretFromAnchor(root, contentRange.start, options)
  const end = setCaretFromAnchor(root, contentRange.end, options)
  if (!start || !end) {
    return null
  }
  const range = ownerDocument.createRange()
  try {
    if (isElementWithoutText(start.node)) {
      range.setStartBefore(start.node)
    } else {
      range.setStart(start.node, start.offset)
    }
    if (isElementWithoutText(end.node)) {
      range.setEndAfter(end.node)
    } else {
      range.setEnd(end.node, end.offset)
    }
  } catch {
    return null
  }
  return range
}

export const playHtmlGotoAnimation = (elements: Element[]) => {
  const nodes = elements.filter((el) => !!el?.classList)
  if (nodes.length === 0) {
    return
  }
  rememberGotoAnimation(nodes)
  for (const el of nodes) {
    el.classList.remove(HTML_GOTO_ANIMATION_CLASS)
    ;(el as HTMLElement).style.removeProperty('animation-delay')
    void (el as HTMLElement).offsetWidth
    el.classList.add(HTML_GOTO_ANIMATION_CLASS)
  }
  window.setTimeout(() => {
    for (const el of nodes) {
      if (!el.isConnected) {
        continue
      }
      el.classList.remove(HTML_GOTO_ANIMATION_CLASS)
      ;(el as HTMLElement).style.removeProperty('animation-delay')
    }
  }, HTML_GOTO_ANIMATION_MS)
}
