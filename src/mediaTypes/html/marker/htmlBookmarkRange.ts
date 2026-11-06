import { compareTagName } from '@foxycape/core/kernal/html/finder'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import type { WritingMode } from '@foxycape/core/kernal/types'
import {
  findFirstVisibleTextOffset,
  getFirstClientRect,
  getLocateClientRect,
  intersectRect,
  isUnsplittableContentElement,
  type EdgeRect,
} from '@foxycape/core/kernal/html/geometry'
import { createRange } from '@foxycape/core/kernal/html/selection'
import { getHtmlSelectionText } from '@/mediaTypes/html/getHtmlSelectionText'
import { getHtmlImageUrl, isHtmlImageElement } from '@/mediaTypes/html/image/collectHtmlImages'

export const BOOKMARK_TEXT_LIMIT = 20

export type BookmarkRangeDraft = {
  range: Range
  text: string
  imageUrl?: string
}

export type BookmarkRangeOptions = {
  /** textContent offset inside the first element, when that element starts off-screen. */
  startTextOffset?: number
}

export type BookmarkVisibleStart =
  | { kind: 'offset'; textOffset: number }
  | { kind: 'fallback' }

const isSvgImageHost = (element: Element) => {
  if (!compareTagName(element.tagName, 'SVG') || element.children.length === 0) {
    return false
  }
  return compareTagName(element.children[0].tagName, 'IMAGE')
}

const resolveImageUrlFrom = (element: Element) => {
  if (isSvgImageHost(element)) {
    return getHtmlImageUrl(element.children[0])
  }
  if (isHtmlImageElement(element)) {
    return getHtmlImageUrl(element)
  }
  return ''
}

const findFirstImage = (element: Element): Element | null => {
  if (isHtmlImageElement(element) || isSvgImageHost(element)) {
    return element
  }
  const nested = element.querySelector('img, image')
  return nested
}

const findStartNode = (element: Element): Node => {
  const childNodes = element.childNodes
  if (childNodes.length === 0) {
    return element
  }
  for (let i = 0; i < childNodes.length; i++) {
    const node = childNodes[i]
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.textContent) {
        return node
      }
      continue
    }
    return findStartNode(node as Element)
  }
  return element
}

const findEndNode = (element: Element, limit: number, acc = { total: 0 }): Node => {
  const childNodes = element.childNodes
  for (let i = 0; i < childNodes.length; i++) {
    const node = childNodes[i]
    if (node.nodeType === Node.TEXT_NODE) {
      acc.total += (node.textContent ?? '').replace(/\s/g, '').length
      if (acc.total >= limit) {
        return node
      }
      continue
    }
    return findEndNode(node as Element, limit, acc)
  }
  return element.lastChild ?? element
}

const setRangeStart = (range: Range, element: Element) => {
  if (isHtmlImageElement(element) || isSvgImageHost(element)) {
    range.setStartBefore(element)
    return
  }
  const startNode = findStartNode(element)
  if (startNode.nodeType === Node.TEXT_NODE) {
    range.setStart(startNode, 0)
    return
  }
  if (isHtmlImageElement(startNode as Element)) {
    range.setStartBefore(startNode)
    return
  }
  range.setStart(element, 0)
}

const setRangeEnd = (range: Range, element: Element) => {
  if (isHtmlImageElement(element) || isSvgImageHost(element)) {
    range.setEndAfter(element)
    return
  }
  const endNode = findEndNode(element, BOOKMARK_TEXT_LIMIT)
  if (endNode.nodeType === Node.TEXT_NODE) {
    range.setEnd(endNode, endNode.textContent?.length ?? 0)
    return
  }
  if (isHtmlImageElement(endNode as Element)) {
    range.setEndAfter(endNode)
    return
  }
  if (endNode.nodeType === Node.ELEMENT_NODE) {
    const childCount = endNode.childNodes.length
    range.setEnd(endNode, childCount > 0 ? childCount : 0)
    return
  }
  range.setEndAfter(element)
}

export const isProgressInVisibleRange = (progress: number, first: number, last: number) => {
  const min = Math.min(first, last)
  const max = Math.max(first, last)
  return progress >= min && progress <= max
}

const strippedFromOffset = (element: Element, textOffset: number) => {
  const raw = element.textContent ?? ''
  const slice = textOffset > 0 ? raw.slice(Math.min(textOffset, raw.length)) : raw
  return slice.replace(/\s/g, '')
}

const expandBookmarkElements = (elements: Element[], startTextOffset = 0) => {
  const expanded = [...elements]
  const first = expanded[0]
  if (expanded.length === 1 && first && strippedFromOffset(first, startTextOffset).length < BOOKMARK_TEXT_LIMIT) {
    const next = first.nextElementSibling
    if (next) {
      expanded.push(next)
    }
  }
  return expanded
}

const consumeVisibleText = (text: string, from: number, limit: number) => {
  let consumed = 0
  const start = Math.min(Math.max(from, 0), text.length)
  for (let index = start; index < text.length; index++) {
    if (!/\s/.test(text.charAt(index))) {
      consumed += 1
      if (consumed >= limit) {
        return { offset: index + 1, consumed, reachedLimit: true }
      }
    }
  }
  return { offset: text.length, consumed, reachedLimit: false }
}

const hasRectSize = (rect: { width: number; height: number }) => rect.width > 0 || rect.height > 0

const rectIntersectsViewport = (rect: DOMRect, viewport: EdgeRect) =>
  hasRectSize(rect) && intersectRect(viewport, rect)

const isBookmarkElementStartInViewport = (element: Element, viewport: EdgeRect) => {
  if (isUnsplittableContentElement(element)) {
    const rects = element.getClientRects()
    const first = rects.length > 0 ? rects[0] : element.getBoundingClientRect()
    return rectIntersectsViewport(first, viewport)
  }
  const textLength = element.textContent?.length ?? 0
  if (textLength <= 0) {
    return rectIntersectsViewport(element.getBoundingClientRect(), viewport)
  }
  const probe = createRange(element, element, 0, 1)
  if (!probe) {
    return true
  }
  return rectIntersectsViewport(getFirstClientRect(probe), viewport)
}

/** Bookmark start stays at 0 when the element begins on screen; otherwise the first visible character. */
export const resolveBookmarkVisibleStart = (
  element: Element,
  viewport: EdgeRect,
  writingMode?: WritingMode,
): BookmarkVisibleStart => {
  if (isBookmarkElementStartInViewport(element, viewport)) {
    return { kind: 'offset', textOffset: 0 }
  }
  if (isUnsplittableContentElement(element)) {
    return { kind: 'fallback' }
  }
  const anchor = findFirstVisibleTextOffset(element, viewport, writingMode)
  if (!anchor || anchor.textOffset <= 0) {
    return { kind: 'offset', textOffset: 0 }
  }
  return { kind: 'offset', textOffset: anchor.textOffset }
}

export const bookmarkStartIntersectsViewport = (range: Range, viewport: EdgeRect) => {
  const rect = getLocateClientRect(range)
  return rectIntersectsViewport(rect, viewport)
}

const placeBookmarkRangeAtOffset = (range: Range, elements: Element[], startTextOffset: number) => {
  const expanded = expandBookmarkElements(elements, startTextOffset)
  const startElement = expanded[0]
  if (!startElement) {
    return false
  }
  const startOffset = Math.min(Math.max(startTextOffset, 0), startElement.textContent?.length ?? 0)
  let remaining = BOOKMARK_TEXT_LIMIT
  let endElement: Element = startElement
  let endOffset = startOffset
  let endAfter = false

  for (let index = 0; index < expanded.length && remaining > 0; index++) {
    const element = expanded[index]
    if (isHtmlImageElement(element) || isSvgImageHost(element)) {
      endElement = element
      endAfter = true
      continue
    }
    const text = element.textContent ?? ''
    const from = index === 0 ? startOffset : 0
    const step = consumeVisibleText(text, from, remaining)
    endElement = element
    endOffset = step.offset
    endAfter = false
    if (step.reachedLimit) {
      break
    }
    remaining -= step.consumed
  }

  if (endAfter) {
    const anchored = createRange(startElement, startElement, startOffset, startOffset)
    if (!anchored) {
      return false
    }
    range.setStart(anchored.startContainer, anchored.startOffset)
    range.setEndAfter(endElement)
    return true
  }
  const anchored = createRange(startElement, endElement, startOffset, endOffset)
  if (!anchored) {
    return false
  }
  range.setStart(anchored.startContainer, anchored.startOffset)
  range.setEnd(anchored.endContainer, anchored.endOffset)
  return true
}

export const collectBookmarkCoverage = (elements: Element[], startTextOffset = 0) => {
  const expanded = expandBookmarkElements(elements, startTextOffset)
  const rangeElements: Element[] = []
  let imageUrl = ''
  let totalText = ''
  let foundText = false
  const pushUnique = (element: Element) => {
    if (!rangeElements.includes(element)) {
      rangeElements.push(element)
    }
  }
  const takeImage = (element: Element) => {
    const url = resolveImageUrlFrom(element)
    if (!isNullOrWhiteSpace(url) && !imageUrl) {
      imageUrl = url
    }
    pushUnique(element)
  }
  for (let index = 0; index < expanded.length; index++) {
    const element = expanded[index]
    const image = findFirstImage(element)
    if (image) {
      takeImage(image)
    }
    const thisText = strippedFromOffset(element, index === 0 ? startTextOffset : 0)
    if (thisText.length > 0) {
      foundText = true
      totalText += thisText
      pushUnique(element)
      if (totalText.length > BOOKMARK_TEXT_LIMIT) {
        break
      }
    }
  }
  return {
    rangeElements: rangeElements.length > 0 ? rangeElements : expanded.slice(0, 1),
    imageUrl: imageUrl || undefined,
    text: foundText ? totalText : '',
  }
}

export const createBookmarkRangeFromElements = (
  ownerDocument: Document,
  elements: Element[],
  options?: BookmarkRangeOptions,
): BookmarkRangeDraft | null => {
  if (elements.length === 0) {
    return null
  }
  const startTextOffset = Math.max(0, options?.startTextOffset ?? 0)
  const coverage = collectBookmarkCoverage(elements, startTextOffset)
  const startElement = coverage.rangeElements[0]
  const endElement = coverage.rangeElements[coverage.rangeElements.length - 1]
  if (!startElement || !endElement) {
    return null
  }
  const range = ownerDocument.createRange()
  try {
    const placed = startTextOffset > 0 && placeBookmarkRangeAtOffset(range, elements, startTextOffset)
    if (!placed) {
      setRangeStart(range, startElement)
      setRangeEnd(range, endElement)
    }
  } catch {
    range.selectNode(startElement)
  }
  return {
    range,
    text: coverage.text ? getHtmlSelectionText(range) : '',
    imageUrl: coverage.imageUrl,
  }
}
