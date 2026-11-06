import type { ReflowableContentRange } from '@foxycape/core/kernal/ContentRange'
import { rangeToReflowableContentRange } from '@/mediaTypes/html/marker/HtmlTextHighlighter'
import { findAncestorMt, snapRangeToIndexedAnchors } from './indexedAnchor'
import {
  findNonWhitespaceEndNode,
  findNonWhitespaceStartNode,
  findTextLineByMtSibling,
  type TextLine,
} from './innerText'

export { findAncestorMt } from './indexedAnchor'

const setRangeToTextLine = (range: Range, line: TextLine) => {
  const anchors = line.nodes.length > 0 ? line.nodes : [line.start, line.end]
  const start = findNonWhitespaceStartNode(anchors)
  const end = findNonWhitespaceEndNode(anchors)
  if (start.nodeType === Node.TEXT_NODE) {
    range.setStart(start, 0)
  } else {
    range.setStartBefore(start)
  }
  if (end.nodeType === Node.TEXT_NODE) {
    range.setEnd(end, (end as Text).nodeValue?.length ?? 0)
  } else {
    range.setEndAfter(end)
  }
}

export const buildClampedNonMtRange = (original: Range, contentContainer: Element): Range | null => {
  const owner = contentContainer.ownerDocument
  if (!owner) {
    return null
  }
  const next = original.cloneRange()
  const startMt = findAncestorMt(next.startContainer)
  if (startMt && contentContainer.contains(startMt)) {
    next.setStartBefore(startMt)
  }
  const endMt = findAncestorMt(next.endContainer)
  if (endMt && contentContainer.contains(endMt)) {
    next.setEndBefore(endMt)
  }
  if (!next.collapsed) {
    return snapRangeToIndexedAnchors(next, contentContainer)
  }
  const mt = findAncestorMt(original.startContainer) ?? findAncestorMt(original.endContainer)
  if (!mt || !contentContainer.contains(mt)) {
    return null
  }
  const line = findTextLineByMtSibling(contentContainer, mt)
  if (!line) {
    return null
  }
  const fallback = owner.createRange()
  setRangeToTextLine(fallback, line)
  return snapRangeToIndexedAnchors(fallback, contentContainer)
}

export const buildMtFallbackContentRange = (
  original: Range,
  contentContainer: Element,
): ReflowableContentRange | null => {
  if (!findAncestorMt(original.startContainer) && !findAncestorMt(original.endContainer)) {
    return null
  }
  const workRange = buildClampedNonMtRange(original, contentContainer)
  if (!workRange) {
    return null
  }
  return rangeToReflowableContentRange(workRange, contentContainer, {
    preferIndexedAnchors: true,
    ignoreMtDescendants: true,
  })
}
