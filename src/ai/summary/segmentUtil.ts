import type { Segment } from './types'

export const isSegmentSummaryFinished = (segment: Segment): boolean => {
  if (segment.isFinished === true) {
    return true
  }
  if (segment.isFinished === false) {
    return false
  }
  return (segment.summary?.length ?? 0) > 0 && segment.isError !== true
}

export const isSegmentSummaryUnusable = (segment: Segment): boolean =>
  !isSegmentSummaryFinished(segment) || segment.isError === true

export const isSegmentSummaryRetryable = (segment: Segment): boolean =>
  isSegmentSummaryUnusable(segment) && (segment.errorCount ?? 0) <= 3

export const sortSegmentsByLinearOrder = (segments: Segment[]): Segment[] => {
  const missing = Number.MAX_SAFE_INTEGER
  return [...segments].sort((a, b) => {
    const sequenceDelta = (a.sequence ?? missing) - (b.sequence ?? missing)
    if (sequenceDelta !== 0) {
      return sequenceDelta
    }
    const fileDelta = (a.startFileIndex ?? 0) - (b.startFileIndex ?? 0)
    if (fileDelta !== 0) {
      return fileDelta
    }
    return (a.startOffset ?? 0) - (b.startOffset ?? 0)
  })
}
