import { describe, expect, it } from 'vitest'
import {
  COLD_START_RESUME_MS,
  formatRelativeLastRead,
  hasStartedReading,
  pickColdStartResume,
  pickContinueReading,
} from '@/bookshelf/continueReading'
import type { BookshelfItem } from '@/bookshelf/types'

const t = (key: string, fallback: string, params?: Record<string, string | number>) => {
  if (!params) {
    return fallback
  }
  return Object.entries(params).reduce(
    (text, [name, value]) => text.replace(`{${name}}`, String(value)),
    fallback,
  )
}

const book = (overrides: Partial<BookshelfItem> = {}): BookshelfItem => ({
  fileName: 'a.epub',
  ...overrides,
})

describe('pickContinueReading', () => {
  it('returns the most recently read in-progress book', () => {
    const pick = pickContinueReading([
      book({ simpleId: 'unread' }),
      book({ simpleId: 'older', progress: 0.2, lastReadDate: 10 }),
      book({ simpleId: 'latest', progress: 0.4, lastReadDate: 30 }),
      book({ simpleId: 'done', progress: 1, lastReadDate: 40 }),
    ])
    expect(pick?.latest.simpleId).toBe('latest')
    expect(pick?.othersCount).toBe(1)
  })

  it('returns null when nothing is in progress', () => {
    expect(pickContinueReading([book(), book({ progress: 1 })])).toBeNull()
  })
})

describe('pickColdStartResume', () => {
  const now = 100_000

  it('opens the only in-progress book read within 48 hours', () => {
    const item = book({ simpleId: 'one', progress: 0.3, lastReadDate: now - 60 * 60 * 1000 })
    expect(pickColdStartResume([item, book({ progress: 1 })], now)?.simpleId).toBe('one')
  })

  it('stays on the shelf when more than one book is in progress', () => {
    expect(
      pickColdStartResume(
        [
          book({ simpleId: 'a', progress: 0.2, lastReadDate: now - 1000 }),
          book({ simpleId: 'b', lastReadDate: now - 2000 }),
        ],
        now,
      ),
    ).toBeNull()
  })

  it('stays on the shelf when the only book was last read 48 hours ago or earlier', () => {
    expect(
      pickColdStartResume(
        [book({ simpleId: 'old', progress: 0.2, lastReadDate: now - COLD_START_RESUME_MS })],
        now,
      ),
    ).toBeNull()
  })
})

describe('hasStartedReading', () => {
  it('treats progress or a last-read date as started', () => {
    expect(hasStartedReading({})).toBe(false)
    expect(hasStartedReading({ progress: 0 })).toBe(false)
    expect(hasStartedReading({ progress: 0.01 })).toBe(true)
    expect(hasStartedReading({ lastReadDate: 1 })).toBe(true)
  })
})

describe('formatRelativeLastRead', () => {
  const now = 10_000_000

  it('formats just now, minutes, hours, and days', () => {
    expect(formatRelativeLastRead(now - 10_000, now, t)).toBe('Just now')
    expect(formatRelativeLastRead(now - 3 * 60 * 1000, now, t)).toBe('3m ago')
    expect(formatRelativeLastRead(now - 5 * 60 * 60 * 1000, now, t)).toBe('5h ago')
    expect(formatRelativeLastRead(now - 3 * 24 * 60 * 60 * 1000, now, t)).toBe('3d ago')
  })
})
