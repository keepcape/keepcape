import { describe, expect, it } from 'vitest'
import { computeBookshelfStats, splitReadingDuration } from '@/bookshelf/bookshelfStats'
import { formatReadingDuration } from '@/bookshelf/formatReadingDuration'
import type { BookshelfItem } from '@/bookshelf/types'

const book = (overrides: Partial<BookshelfItem> = {}): BookshelfItem => ({
  fileName: 'a.epub',
  ...overrides,
})

describe('computeBookshelfStats', () => {
  it('counts total, read, reading, and duration across the shelf', () => {
    const stats = computeBookshelfStats([
      book({ simpleId: 'a' }),
      book({ simpleId: 'b', progress: 0.4, duration: 90 }),
      book({ simpleId: 'c', lastReadDate: 1, duration: 30 }),
      book({ simpleId: 'd', progress: 1, duration: 3600 }),
    ])
    expect(stats).toEqual({
      total: 4,
      read: 1,
      reading: 2,
      unread: 1,
      synced: 0,
      unsynced: 4,
      duration: 3720,
    })
  })

  it('treats missing duration as zero', () => {
    expect(computeBookshelfStats([book(), book({ progress: 1 })])).toEqual({
      total: 2,
      read: 1,
      reading: 0,
      unread: 1,
      synced: 0,
      unsynced: 2,
      duration: 0,
    })
  })

  it('counts a manual read override as finished', () => {
    expect(computeBookshelfStats([book({ progress: 0.2, manualReadStatus: 'read' })])).toEqual({
      total: 1,
      read: 1,
      reading: 0,
      unread: 0,
      synced: 0,
      unsynced: 1,
      duration: 0,
    })
  })

  it('counts synced and unsynced documents separately from reading status', () => {
    expect(
      computeBookshelfStats([
        book({ remoteResourceId: 'remote-1', progress: 1 }),
        book({ from: 'googledrive' }),
        book({ progress: 0.2 }),
      ]),
    ).toEqual({
      total: 3,
      read: 1,
      reading: 1,
      unread: 1,
      synced: 2,
      unsynced: 1,
      duration: 0,
    })
  })

  it('counts an unmarked netdisk book as unsynced in selected scope', () => {
    expect(
      computeBookshelfStats(
        [
          book({ from: 'googledrive', customFileId: 'drive-1' }),
          book({ from: 'googledrive', customFileId: 'drive-2', allowSync: true }),
        ],
        'selected',
      ),
    ).toMatchObject({ synced: 1, unsynced: 1 })
  })
})

describe('formatReadingDuration', () => {
  const t = (_key: string, fallback: string, params?: Record<string, string | number>) => {
    if (!params) {
      return fallback
    }
    return Object.entries(params).reduce(
      (text, [name, value]) => text.replace(`{${name}}`, String(value)),
      fallback,
    )
  }

  it('formats hours, minutes, and seconds', () => {
    expect(splitReadingDuration(3725)).toEqual({ hours: 1, minutes: 2, seconds: 5 })
    expect(formatReadingDuration(3725, t)).toBe('1h 2m 5s')
    expect(formatReadingDuration(3605, t)).toBe('1h 5s')
    expect(formatReadingDuration(3600, t)).toBe('1h')
    expect(formatReadingDuration(90, t)).toBe('1m 30s')
    expect(formatReadingDuration(60, t)).toBe('1m')
    expect(formatReadingDuration(20, t)).toBe('20s')
    expect(formatReadingDuration(0, t)).toBe('0s')
  })
})
