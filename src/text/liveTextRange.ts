const mapCharOffsetToTextPosition = (
  root: Node,
  charOffset: number,
): { node: Text; offset: number } | null => {
  if (charOffset < 0) {
    return null
  }
  const walker = root.ownerDocument?.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  if (!walker) {
    return null
  }
  let accumulated = 0
  let lastText: Text | null = null
  let current: Text | null
  while ((current = walker.nextNode() as Text | null)) {
    lastText = current
    const length = (current.textContent ?? '').length
    if (charOffset < accumulated + length) {
      return { node: current, offset: charOffset - accumulated }
    }
    accumulated += length
  }
  if (lastText) {
    return { node: lastText, offset: (lastText.textContent ?? '').length }
  }
  return null
}

export const charOffsetsToRange = (
  root: Element,
  start: number,
  length: number,
): Range | null => {
  const ownerDocument = root.ownerDocument
  if (!ownerDocument) {
    return null
  }
  const startPos = mapCharOffsetToTextPosition(root, start)
  const endPos = mapCharOffsetToTextPosition(root, start + Math.max(0, length))
  if (!startPos || !endPos) {
    return null
  }
  const range = ownerDocument.createRange()
  try {
    range.setStart(startPos.node, startPos.offset)
    range.setEnd(endPos.node, endPos.offset)
  } catch {
    return null
  }
  return range
}

const collapseWhitespace = (value: string) => value.replace(/\s+/g, ' ').trim()

const closestIndexOf = (haystack: string, needle: string, hint: number) => {
  let closest = haystack.indexOf(needle)
  if (closest < 0) {
    return -1
  }
  let next = closest
  while (next >= 0) {
    if (Math.abs(next - hint) < Math.abs(closest - hint)) {
      closest = next
    }
    next = haystack.indexOf(needle, next + 1)
  }
  return closest
}

/** Map a whitespace-collapsed snippet back onto live DOM text. */
export const findCollapsedSnippet = (
  liveText: string,
  snippet: string,
  hint = 0,
): { start: number; length: number } | undefined => {
  const needle = collapseWhitespace(snippet)
  if (!needle || !liveText) {
    return undefined
  }
  const exact = closestIndexOf(liveText, needle, hint)
  if (exact >= 0) {
    return { start: exact, length: needle.length }
  }

  const map: number[] = []
  let collapsed = ''
  for (let i = 0; i < liveText.length; i++) {
    const ch = liveText[i] ?? ''
    if (/\s/.test(ch)) {
      if (collapsed.endsWith(' ')) {
        continue
      }
      map.push(i)
      collapsed += ' '
    } else {
      map.push(i)
      collapsed += ch
    }
  }
  const collapsedHint = map.reduce((best, liveIndex, collapsedIndex) => {
    const bestLive = map[best] ?? 0
    return Math.abs(liveIndex - hint) < Math.abs(bestLive - hint) ? collapsedIndex : best
  }, 0)
  const collapsedStart = closestIndexOf(collapsed, needle, collapsedHint)
  if (collapsedStart < 0) {
    return undefined
  }
  const startLive = map[collapsedStart]
  const endLive = map[collapsedStart + needle.length - 1]
  if (startLive == null || endLive == null) {
    return undefined
  }
  return { start: startLive, length: endLive - startLive + 1 }
}

export const remapOffsetsToLiveText = (
  liveText: string,
  start: number,
  length: number,
  needle?: string,
): { start: number; length: number } => {
  const snippet = needle && needle.length > 0 ? needle : liveText.slice(start, start + length)
  if (!snippet) {
    return { start, length }
  }
  if (liveText.slice(start, start + snippet.length) === snippet) {
    return { start, length: snippet.length }
  }
  const found = findCollapsedSnippet(liveText, snippet, start)
  if (found) {
    return found
  }
  return { start, length }
}

export const resolveRangeAnchorElement = (range: Range): Element | null => {
  const node = range.startContainer
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement
}
