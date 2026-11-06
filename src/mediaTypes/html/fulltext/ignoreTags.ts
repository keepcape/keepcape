import type { FulltextTextScope } from '@/fulltext-translate/compat/types'

const normalizeTag = (tag: string) => tag.trim().toLowerCase()

const toTagSet = (tags?: string[]) => new Set((tags ?? []).map(normalizeTag).filter(Boolean))

const normalizeScope = (scope: FulltextTextScope | string[]): FulltextTextScope =>
  Array.isArray(scope) ? { ignoreTags: scope } : scope

const nearestNamedAncestor = (node: Node, tags: Set<string>): Element | null => {
  if (tags.size === 0) {
    return null
  }
  let current: Node | null = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement
  while (current && current.nodeType === Node.ELEMENT_NODE) {
    const name = (current as Element).tagName?.toLowerCase() ?? ''
    if (tags.has(name)) {
      return current as Element
    }
    current = current.parentElement
  }
  return null
}

const hasNamedAncestor = (node: Node, tags: Set<string>): boolean =>
  nearestNamedAncestor(node, tags) != null

export const isTextInScope = (node: Node, scope: FulltextTextScope | string[]): boolean => {
  const { includeTags, ignoreTags } = normalizeScope(scope)
  const include = toTagSet(includeTags)
  const ignore = toTagSet(ignoreTags)
  if (include.size > 0) {
    return hasNamedAncestor(node, include)
  }
  if (ignore.size > 0) {
    return !hasNamedAncestor(node, ignore)
  }
  return true
}

const layerRootOf = (node: Node, scope: FulltextTextScope): Node => {
  const include = toTagSet(scope.includeTags)
  if (include.size > 0) {
    return nearestNamedAncestor(node, include) ?? node
  }
  return nearestNamedAncestor(node, new Set(['st'])) ?? node.parentElement ?? node
}

const collectAllowedTextNodes = (root: Node, scope: FulltextTextScope): Text[] => {
  const ownerDocument = root.nodeType === Node.DOCUMENT_NODE ? (root as Document) : root.ownerDocument
  if (!ownerDocument) {
    return []
  }
  const walker = ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  let current = walker.nextNode()
  while (current) {
    if (isTextInScope(current, scope)) {
      nodes.push(current as Text)
    }
    current = walker.nextNode()
  }
  return nodes
}

const createRange = (
  ownerDocument: Document,
  start: { node: Text; offset: number },
  end: { node: Text; offset: number },
): Range | null => {
  const range = ownerDocument.createRange()
  try {
    range.setStart(start.node, start.offset)
    range.setEnd(end.node, end.offset)
  } catch {
    return null
  }
  return range
}

export const getTextForScope = (root: Node, scope: FulltextTextScope | string[]): string => {
  const normalized = normalizeScope(scope)
  const include = toTagSet(normalized.includeTags)
  const ignore = toTagSet(normalized.ignoreTags)
  if (include.size === 0 && ignore.size === 0) {
    return root.textContent ?? ''
  }
  return collectAllowedTextNodes(root, normalized)
    .map((node) => node.textContent ?? '')
    .join('')
}

export const getTextOffsetForScope = (
  root: Element,
  node: Node,
  offset: number,
  scope: FulltextTextScope | string[],
): number => {
  const normalized = normalizeScope(scope)
  if (!root.contains(node) && root !== node) {
    return 0
  }
  const ownerDocument = root.ownerDocument
  if (!ownerDocument) {
    return Math.max(0, offset)
  }
  let caret: { node: Node; offset: number } = { node, offset }
  if (!isTextInScope(node, normalized)) {
    const include = toTagSet(normalized.includeTags)
    const ignore = toTagSet(normalized.ignoreTags)
    const boundary =
      (include.size > 0 ? nearestNamedAncestor(node, include) : null) ??
      (ignore.size > 0 ? nearestNamedAncestor(node, ignore) : null)
    if (boundary) {
      caret = { node: boundary, offset: 0 }
    }
  }
  let accumulated = 0
  for (const current of collectAllowedTextNodes(root, normalized)) {
    const length = (current.textContent ?? '').length
    if (current === caret.node) {
      return accumulated + Math.min(Math.max(caret.offset, 0), length)
    }
    const position = caret.node.compareDocumentPosition(current)
    if (position & Node.DOCUMENT_POSITION_FOLLOWING) {
      return accumulated
    }
    accumulated += length
  }
  return accumulated
}

export const charOffsetsToRangesForScope = (
  root: Element,
  start: number,
  length: number,
  scope: FulltextTextScope | string[],
): Range[] => {
  const ownerDocument = root.ownerDocument
  if (!ownerDocument || start < 0) {
    return []
  }
  const normalized = normalizeScope(scope)
  const nodes = collectAllowedTextNodes(root, normalized)
  if (nodes.length === 0) {
    return []
  }
  const end = start + Math.max(0, length)
  type Slice = { node: Text; start: number; end: number; layer: Node }
  const slices: Slice[] = []
  let accumulated = 0
  for (const node of nodes) {
    const nodeLength = (node.textContent ?? '').length
    const nodeStart = accumulated
    const nodeEnd = accumulated + nodeLength
    accumulated = nodeEnd
    if (end <= nodeStart || start >= nodeEnd) {
      continue
    }
    slices.push({
      node,
      start: Math.max(0, start - nodeStart),
      end: Math.min(nodeLength, end - nodeStart),
      layer: layerRootOf(node, normalized),
    })
  }
  if (slices.length === 0) {
    return []
  }
  const ranges: Range[] = []
  let groupStart = slices[0]
  let groupEnd = slices[0]
  const flush = () => {
    const range = createRange(
      ownerDocument,
      { node: groupStart.node, offset: groupStart.start },
      { node: groupEnd.node, offset: groupEnd.end },
    )
    if (range) {
      ranges.push(range)
    }
  }
  for (let i = 1; i < slices.length; i++) {
    const slice = slices[i]
    if (slice.layer !== groupStart.layer) {
      flush()
      groupStart = slice
    }
    groupEnd = slice
  }
  flush()
  return ranges
}

export const charOffsetsToRangeForScope = (
  root: Element,
  start: number,
  length: number,
  scope: FulltextTextScope | string[],
): Range | null => charOffsetsToRangesForScope(root, start, length, scope)[0] ?? null

export const getTextOffsetIgnoringTags = (
  root: Element,
  node: Node,
  offset: number,
  ignoreTags: string[],
): number => getTextOffsetForScope(root, node, offset, { ignoreTags })

export const getTextIgnoringTags = (root: Node, ignoreTags: string[]): string =>
  getTextForScope(root, { ignoreTags })

export const charOffsetsToRangeIgnoringTags = (
  root: Element,
  start: number,
  length: number,
  ignoreTags: string[],
): Range | null => charOffsetsToRangeForScope(root, start, length, { ignoreTags })
