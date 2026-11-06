import type { Segment } from '../summary/types'

export const joinSegmentSummariesWithNewlines = (segments: Segment[]): string =>
  segments
    .map((segment) => (segment.summary ?? '').trim())
    .filter((text) => text.length > 0)
    .join('\n')
