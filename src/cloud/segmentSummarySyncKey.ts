/**
 * Official sync index key for one segment-summaries row.
 * `simpleId` is the local book id; `segmentId` is SHA-1(simpleId + SHA-1(text)).
 * Colon matches other composite sync keys (glossary, translate hints) and
 * does not appear in hex hashes, unlike `-`.
 */
export const segmentSummarySyncKey = (simpleId?: string, segmentId?: string) => {
  const book = simpleId?.trim() ?? ''
  const segment = segmentId?.trim() ?? ''
  if (!book || !segment) {
    return ''
  }
  return `${book}:${segment}`
}

export const parseSegmentSummarySyncKey = (key: string) => {
  const raw = key.trim()
  const sep = raw.indexOf(':')
  if (sep <= 0 || sep === raw.length - 1) {
    return undefined
  }
  return {
    simpleId: raw.slice(0, sep),
    segmentId: raw.slice(sep + 1),
  }
}
