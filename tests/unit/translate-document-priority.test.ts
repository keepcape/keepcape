import { describe, expect, it } from 'vitest'
import {
  compareTranslateDocPriority,
  rankTranslateDocument,
  shouldPreemptTranslateJob,
} from '@/fulltext-translate/translateDocumentPriority'

const ranked = (
  index: number,
  firstVisibleIndex: number,
  lastVisibleIndex: number,
  enqueuedAt = 0,
) => ({
  index,
  ...rankTranslateDocument(index, firstVisibleIndex, lastVisibleIndex),
  enqueuedAt,
})

describe('rankTranslateDocument', () => {
  it('translates the visible chapter, then nearer following chapters, then nearer preceding chapters', () => {
    const visibleIndex = 2
    const ordered = [
      ranked(0, visibleIndex, visibleIndex),
      ranked(5, visibleIndex, visibleIndex),
      ranked(1, visibleIndex, visibleIndex),
      ranked(2, visibleIndex, visibleIndex),
      ranked(3, visibleIndex, visibleIndex),
    ].sort(compareTranslateDocPriority)
    expect(ordered.map((item) => item.index)).toEqual([2, 3, 5, 1, 0])
  })

  it('keeps every visible chapter ahead of neighbors when several chapters are on screen', () => {
    const ordered = [
      ranked(4, 2, 3),
      ranked(1, 2, 3),
      ranked(3, 2, 3),
      ranked(2, 2, 3),
      ranked(0, 2, 3),
    ].sort(compareTranslateDocPriority)
    expect(ordered.map((item) => item.index)).toEqual([2, 3, 4, 1, 0])
  })

  it('uses enqueue time when two documents share a rank', () => {
    const later = ranked(4, 2, 2, 20)
    const earlier = ranked(4, 2, 2, 10)
    expect(compareTranslateDocPriority(earlier, later)).toBeLessThan(0)
  })

  it('does not preempt a job for a closer chapter in the same tier', () => {
    const runningAfter = rankTranslateDocument(5, 2, 2)
    const nearerAfter = rankTranslateDocument(3, 2, 2)
    const following = rankTranslateDocument(4, 2, 2)
    const preceding = rankTranslateDocument(1, 2, 2)
    const visible = rankTranslateDocument(2, 2, 2)
    expect(shouldPreemptTranslateJob(runningAfter, nearerAfter)).toBe(false)
    expect(shouldPreemptTranslateJob(preceding, following)).toBe(true)
    expect(shouldPreemptTranslateJob(following, visible)).toBe(true)
    expect(shouldPreemptTranslateJob(visible, following)).toBe(false)
  })
})
