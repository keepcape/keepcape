import { describe, expect, it } from 'vitest'
import { matchesReadStatus } from '@/bookshelf/readStatus'
import { deriveReadStatus } from '@/resource'
import type { BookshelfItem } from '@/bookshelf/types'

const book = (overrides: Partial<BookshelfItem> = {}): BookshelfItem => ({
  fileName: 'a.epub',
  ...overrides,
})

describe('deriveReadStatus', () => {
  it('marks a book unread when there is no progress and no last read date', () => {
    expect(deriveReadStatus(book())).toBe('unread')
    expect(deriveReadStatus(book({ progress: 0 }))).toBe('unread')
  })

  it('marks a book reading when progress is between 0 and 1', () => {
    expect(deriveReadStatus(book({ progress: 0.2 }))).toBe('reading')
  })

  it('marks a book reading when it was opened but not finished', () => {
    expect(deriveReadStatus(book({ lastReadDate: 10 }))).toBe('reading')
    expect(deriveReadStatus(book({ progress: 0, lastReadDate: 10 }))).toBe('reading')
  })

  it('marks a book read when progress is complete', () => {
    expect(deriveReadStatus(book({ progress: 1 }))).toBe('read')
    expect(deriveReadStatus(book({ progress: 1, lastReadDate: 10 }))).toBe('read')
  })

  it('lets a manual override win over progress and last read date', () => {
    expect(deriveReadStatus(book({ progress: 0.2, manualReadStatus: 'read' }))).toBe('read')
    expect(deriveReadStatus(book({ progress: 1, manualReadStatus: 'unread' }))).toBe('unread')
    expect(deriveReadStatus(book({ lastReadDate: 10, manualReadStatus: 'unread' }))).toBe('unread')
  })
})

describe('matchesReadStatus', () => {
  it('lets every book through the all filter', () => {
    expect(matchesReadStatus(book(), 'all')).toBe(true)
    expect(matchesReadStatus(book({ progress: 1 }), 'all')).toBe(true)
  })

  it('filters by the derived status', () => {
    expect(matchesReadStatus(book(), 'unread')).toBe(true)
    expect(matchesReadStatus(book({ progress: 0.4 }), 'reading')).toBe(true)
    expect(matchesReadStatus(book({ progress: 1 }), 'read')).toBe(true)
    expect(matchesReadStatus(book({ progress: 1 }), 'unread')).toBe(false)
    expect(matchesReadStatus(book({ progress: 0.4, manualReadStatus: 'read' }), 'read')).toBe(true)
    expect(matchesReadStatus(book({ progress: 1, manualReadStatus: 'unread' }), 'unread')).toBe(true)
  })
})
