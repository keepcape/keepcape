import { describe, expect, it } from 'vitest'
import {
  MIN_SESSION_CHARS,
  RESUME_HOOK_GAP_MS,
  estimateMovedChars,
  locationKey,
  serializeLocation,
  shouldReplaceLastSession,
  resumeGapAnchor,
  shouldShowResumeHook,
} from '@/bookshelf/resumeHook/sessionSpan'
import { advanceSpinePoint, orderPoints, trimRecapText } from '@/bookshelf/resumeHook/locationRange'
import type { SpineTextResult } from '@/services/texts/ITextBuilder'

describe('serializeLocation', () => {
  it('keeps url, offset, and progress fields', () => {
    expect(
      serializeLocation({
        url: '2',
        current: 0.4,
        unit: 'ratio',
        textOffset: 120,
        total: 1,
      }),
    ).toEqual({
      url: '2',
      current: 0.4,
      unit: 'ratio',
      textOffset: 120,
      total: 1,
    })
  })
})

describe('estimateMovedChars', () => {
  it('uses textOffset on the same file', () => {
    expect(
      estimateMovedChars({ url: '1', textOffset: 10 }, { url: '1', textOffset: 500 }),
    ).toBe(490)
  })

  it('treats a different file as enough movement', () => {
    expect(estimateMovedChars({ url: '1', textOffset: 10 }, { url: '2', textOffset: 12 })).toBeGreaterThan(
      MIN_SESSION_CHARS,
    )
  })
})

describe('shouldReplaceLastSession', () => {
  it('keeps the previous session when almost nothing was read', () => {
    expect(
      shouldReplaceLastSession({
        startedAt: 1,
        endedAt: 2,
        startLocation: { url: '1', textOffset: 10 },
        endLocation: { url: '1', textOffset: 40 },
      }),
    ).toBe(false)
  })

  it('replaces when the reader moved far enough', () => {
    expect(
      shouldReplaceLastSession({
        startedAt: 1,
        endedAt: 2,
        startLocation: { url: '1', textOffset: 10 },
        endLocation: { url: '1', textOffset: 10 + MIN_SESSION_CHARS },
      }),
    ).toBe(true)
  })
})

describe('shouldShowResumeHook', () => {
  const now = RESUME_HOOK_GAP_MS * 3

  it('shows after 24 hours', () => {
    expect(shouldShowResumeHook(now - RESUME_HOOK_GAP_MS, now)).toBe(true)
  })

  it('hides before 24 hours or without a date', () => {
    expect(shouldShowResumeHook(now - RESUME_HOOK_GAP_MS + 1, now)).toBe(false)
    expect(shouldShowResumeHook(undefined, now)).toBe(false)
  })
})

describe('resumeGapAnchor', () => {
  const now = RESUME_HOOK_GAP_MS * 3
  const oldEndedAt = now - RESUME_HOOK_GAP_MS * 2

  it('uses the more recent of session end and last read', () => {
    expect(resumeGapAnchor(10, 20)).toBe(20)
    expect(resumeGapAnchor(30, 20)).toBe(30)
    expect(resumeGapAnchor(12, undefined)).toBe(12)
    expect(resumeGapAnchor(undefined, 8)).toBe(8)
    expect(resumeGapAnchor(undefined, undefined)).toBeUndefined()
  })

  it('hides the hook when lastReadDate is newer than the cached session', () => {
    expect(shouldShowResumeHook(resumeGapAnchor(oldEndedAt, now), now)).toBe(false)
  })

  it('still shows when both dates are older than 24 hours', () => {
    expect(shouldShowResumeHook(resumeGapAnchor(oldEndedAt, oldEndedAt + 1000), now)).toBe(true)
  })
})

describe('locationKey', () => {
  it('changes when the end location moves', () => {
    const start = { url: '1', textOffset: 0 }
    expect(locationKey(start, { url: '1', textOffset: 10 })).not.toBe(
      locationKey(start, { url: '1', textOffset: 20 }),
    )
  })
})

describe('trimRecapText', () => {
  it('keeps the end of a long recap', () => {
    const text = `${'前'.repeat(20)}${'后'.repeat(12)}`
    expect(trimRecapText(text, 12)).toBe('后'.repeat(12))
  })
})

describe('orderPoints and advanceSpinePoint', () => {
  it('orders reversed points', () => {
    expect(orderPoints({ fileIndex: 2, offset: 8 }, { fileIndex: 1, offset: 3 })).toEqual({
      start: { fileIndex: 1, offset: 3 },
      end: { fileIndex: 2, offset: 8 },
    })
  })

  it('walks into the next spine file', () => {
    const spines = [
      { url: 'a', text: '', length: 100, fileIndex: 0 },
      { url: 'b', text: '', length: 80, fileIndex: 1 },
    ] as SpineTextResult[]
    expect(advanceSpinePoint(spines, { fileIndex: 0, offset: 90 }, 30)).toEqual({
      fileIndex: 1,
      offset: 20,
    })
  })
})
