import { isNodeVisiblyPresent } from '@foxycape/core/kernal/html/translationAnchor'

const LINE_BREAKS = /\r\n|\r|\n/g

const PREFORMATTED_WHITE_SPACE = new Set(['pre', 'pre-wrap', 'pre-line', 'break-spaces'])

const HORIZONTAL_WS_AT_START = /^[^\S\n\r]+/

const isWhitespaceOnly = (value: string) => value.length > 0 && !/\S/.test(value)

const isBetweenElements = (textNode: Text) => {
  const prev = textNode.previousSibling
  const next = textNode.nextSibling
  return prev?.nodeType === Node.ELEMENT_NODE || next?.nodeType === Node.ELEMENT_NODE
}

const preservesNewlines = (textNode: Text) => {
  const parent = textNode.parentElement
  if (!parent) {
    return false
  }
  if (parent.closest('pre, textarea')) {
    return true
  }
  const whiteSpace = parent.ownerDocument.defaultView?.getComputedStyle(parent).whiteSpace
  return !!whiteSpace && PREFORMATTED_WHITE_SPACE.has(whiteSpace)
}

const formatTextSlice = (textNode: Text, slice: string) => {
  if (preservesNewlines(textNode)) {
    return slice
  }
  if (isWhitespaceOnly(slice) && isBetweenElements(textNode)) {
    return slice.replace(/[^\n\r]/g, '')
  }
  return slice.replace(LINE_BREAKS, ' ')
}

const sliceTextNode = (range: Range, textNode: Text) => {
  const value = textNode.data ?? ''
  const start = textNode === range.startContainer ? range.startOffset : 0
  const end = textNode === range.endContainer ? range.endOffset : value.length
  if (start >= end) {
    return ''
  }
  return formatTextSlice(textNode, value.slice(start, end))
}

const appendSlice = (text: string, textNode: Text, slice: string) => {
  if (!slice) {
    return text
  }
  if (!preservesNewlines(textNode) && /[\n\r]$/.test(text)) {
    return text + slice.replace(HORIZONTAL_WS_AT_START, '')
  }
  return text + slice
}

const collectVisibleTextNodes = (range: Range): Text[] => {
  const ancestor = range.commonAncestorContainer
  if (ancestor.nodeType === Node.TEXT_NODE) {
    return isNodeVisiblyPresent(ancestor) ? [ancestor as Text] : []
  }
  const doc = ancestor.nodeType === Node.DOCUMENT_NODE ? (ancestor as Document) : ancestor.ownerDocument
  if (!doc) {
    return []
  }
  const nodes: Text[] = []
  const walker = doc.createTreeWalker(ancestor, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode() as Text | null
  while (node) {
    if (range.intersectsNode(node) && isNodeVisiblyPresent(node)) {
      nodes.push(node)
    }
    node = walker.nextNode() as Text | null
  }
  return nodes
}

export const clampRangeToVisibleText = (range: Range): Range => {
  const next = range.cloneRange()
  const nodes = collectVisibleTextNodes(range)
  if (nodes.length === 0) {
    return next
  }
  const first = nodes[0]
  const last = nodes[nodes.length - 1]
  const startOffset = first === range.startContainer ? range.startOffset : 0
  const endOffset = last === range.endContainer ? range.endOffset : last.data.length
  try {
    next.setStart(first, Math.min(startOffset, first.data.length))
    next.setEnd(last, Math.min(endOffset, last.data.length))
  } catch {
    return range.cloneRange()
  }
  return next
}

export const getHtmlSelectionText = (range: Range) => {
  const nodes = collectVisibleTextNodes(range)
  if (nodes.length === 0) {
    return ''
  }
  let text = ''
  for (const node of nodes) {
    text = appendSlice(text, node, sliceTextNode(range, node))
  }
  return text.trim()
}
