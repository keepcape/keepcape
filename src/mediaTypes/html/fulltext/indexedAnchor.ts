import { ElementInitialNumberName, MTTAG } from '@foxycape/core/kernal'
import { compareTagName } from '@foxycape/core/kernal/html/finder'

export const getInitialIndex = (el: Element | null | undefined): string =>
  el?.getAttribute(ElementInitialNumberName)?.trim() ?? ''

export const findAncestorMt = (node: Node | null): Element | null => {
  let current: Element | null =
    node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement ?? null
  while (current) {
    if (compareTagName(current.tagName, MTTAG)) {
      return current
    }
    current = current.parentElement
  }
  return null
}

const findIndexedSibling = (el: Element): Element | null => {
  let prev = el.previousElementSibling
  while (prev) {
    if (getInitialIndex(prev)) {
      return prev
    }
    prev = prev.previousElementSibling
  }
  let next = el.nextElementSibling
  while (next) {
    if (getInitialIndex(next)) {
      return next
    }
    next = next.nextElementSibling
  }
  return null
}

const isFence = (current: Element, fence?: Element | null) => {
  if (!fence) {
    return compareTagName(current.tagName, 'BODY')
  }
  return current === fence
}

/**
 * Walk to a nearby book node that still has `data-initial-index`.
 * Prefer previous/next element siblings, then the parent, and stop at `fence`.
 */
export const resolveIndexedAnchor = (
  node: Node | null,
  fence?: Element | null,
): Element | null => {
  let current: Element | null =
    node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement ?? null
  while (current && !isFence(current, fence)) {
    if (getInitialIndex(current)) {
      return current
    }
    const sibling = findIndexedSibling(current)
    if (sibling) {
      return sibling
    }
    current = current.parentElement
    if (fence && current && current !== fence && !fence.contains(current)) {
      break
    }
  }
  if (current && getInitialIndex(current) && !compareTagName(current.tagName, 'BODY')) {
    return current
  }
  return null
}

const firstTextIn = (el: Element): Text | null => {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  return walker.nextNode() as Text | null
}

const lastTextIn = (el: Element): Text | null => {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let last: Text | null = null
  let node = walker.nextNode() as Text | null
  while (node) {
    last = node
    node = walker.nextNode() as Text | null
  }
  return last
}

const isBlankText = (node: Node | null): boolean =>
  !!node && node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()

const endReferenceNode = (range: Range): Node => {
  if (range.endContainer.nodeType === Node.TEXT_NODE) {
    return range.endContainer
  }
  if (range.endContainer.nodeType === Node.ELEMENT_NODE && range.endOffset > 0) {
    let node: Node | null = range.endContainer.childNodes[range.endOffset - 1] ?? null
    while (node && isBlankText(node)) {
      node = node.previousSibling
    }
    return node ?? range.endContainer
  }
  return range.endContainer
}

export const snapRangeToIndexedAnchors = (range: Range, fence: Element): Range => {
  const startEl = resolveIndexedAnchor(range.startContainer, fence)
  const endEl = resolveIndexedAnchor(endReferenceNode(range), fence)
  if (!startEl && !endEl) {
    return range
  }
  const next = range.cloneRange()
  try {
    const startText = startEl ? firstTextIn(startEl) : null
    const endText = endEl ? lastTextIn(endEl) : null
    if (startText) {
      next.setStart(startText, 0)
    } else if (startEl) {
      next.setStartBefore(startEl)
    }
    if (endText) {
      next.setEnd(endText, endText.data.length)
    } else if (endEl) {
      next.setEndAfter(endEl)
    }
  } catch {
    return range
  }
  return next
}
