/** Matches `[f1-90-109]` (and fullwidth brackets). */
export const TEXT_LOCATION_PATTERN = /\[f(\d{1,7})[‑-](\d{1,7})[‑-](\d{1,7})\]/g

export type TextLocation = {
  fileIndex: number
  startOffset: number
  endOffset: number
  raw: string
  index: number
  length: number
}

const toInt = (value: string) => {
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) ? parsed : -1
}

export const formatTextLocation = (fileIndex: number, startOffset: number, endOffset: number) =>
  `[f${fileIndex}-${startOffset}-${endOffset}]`

export const parseTextLocations = (content: string): TextLocation[] => {
  if (!content) {
    return []
  }
  const results: TextLocation[] = []
  const pattern = new RegExp(TEXT_LOCATION_PATTERN.source, 'g')
  for (const match of content.matchAll(pattern)) {
    const fileIndex = toInt(match[1] ?? '')
    const startOffset = toInt(match[2] ?? '')
    const endOffset = toInt(match[3] ?? '')
    if (fileIndex < 0 || startOffset < 0 || endOffset < 0 || match.index == null) {
      continue
    }
    results.push({
      fileIndex,
      startOffset,
      endOffset,
      raw: match[0].replace(/\s+/g, ''),
      index: match.index,
      length: match[0].length,
    })
  }
  return results
}
