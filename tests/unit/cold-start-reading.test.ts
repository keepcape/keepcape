import { describe, expect, it } from 'vitest'
import {
  applyReadingSetChange,
  ColdStartReadingStore,
  pickStoredColdStart,
  readingSetFromResources,
  type ColdStartReadingEntry,
} from '@/bookshelf/coldStartReading'
import { COLD_START_RESUME_MS } from '@/bookshelf/continueReading'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { BookshelfItem } from '@/bookshelf/types'

const book = (overrides: Partial<BookshelfItem> = {}): BookshelfItem => ({
  fileName: 'a.epub',
  ...overrides,
})

const memoryKv = () => {
  const rows = new Map<string, unknown>()
  const kv = {
    get: async <T>(tableName: string, key: string) => (rows.get(`${tableName}:${key}`) ?? null) as T,
    set: async <T>(tableName: string, key: string, content: T) => {
      rows.set(`${tableName}:${key}`, content)
    },
  }
  return kv as unknown as IKVStorage
}

describe('readingSetFromResources', () => {
  it('keeps only in-progress books that have a last-read time', () => {
    expect(
      readingSetFromResources([
        book({ simpleId: 'reading', progress: 0.4, lastReadDate: 30 }),
        book({ simpleId: 'done', progress: 1, lastReadDate: 40 }),
        book({ simpleId: 'unread' }),
        book({ simpleId: 'marked', progress: 0.2, lastReadDate: 10, manualReadStatus: 'read' }),
        book({ progress: 0.2, lastReadDate: 5 }),
      ]),
    ).toEqual([{ simpleId: 'reading', lastReadDate: 30 }])
  })
})

describe('applyReadingSetChange', () => {
  const entries: ColdStartReadingEntry[] = [{ simpleId: 'a', lastReadDate: 10 }]

  it('updates the open book and drops it once it is finished or marked read', () => {
    expect(applyReadingSetChange(entries, book({ simpleId: 'a', progress: 0.5, lastReadDate: 30 }))).toEqual([
      { simpleId: 'a', lastReadDate: 30 },
    ])
    expect(applyReadingSetChange(entries, book({ simpleId: 'a', progress: 1, lastReadDate: 40 }))).toEqual([])
    expect(
      applyReadingSetChange(entries, book({ simpleId: 'a', progress: 0.2, lastReadDate: 12, manualReadStatus: 'unread' })),
    ).toEqual([])
  })

  it('adds a second in-progress book', () => {
    expect(applyReadingSetChange(entries, book({ simpleId: 'b', lastReadDate: 20 }))).toEqual([
      { simpleId: 'a', lastReadDate: 10 },
      { simpleId: 'b', lastReadDate: 20 },
    ])
  })
})

describe('ColdStartReadingStore', () => {
  it('does not seed a partial set before the shelf has been scanned', async () => {
    const store = new ColdStartReadingStore(memoryKv())
    expect(await store.read('owner')).toBeNull()
    await store.apply('owner', book({ simpleId: 'a', progress: 0.2, lastReadDate: 10 }))
    expect(await store.read('owner')).toBeNull()
  })

  it('rewrites from the shelf, then applies later reads and deletes', async () => {
    const store = new ColdStartReadingStore(memoryKv())
    await store.rewrite('owner', [
      book({ simpleId: 'a', progress: 0.2, lastReadDate: 10 }),
      book({ simpleId: 'done', progress: 1, lastReadDate: 50 }),
    ])
    expect(await store.read('owner')).toEqual([{ simpleId: 'a', lastReadDate: 10 }])
    await store.apply('owner', book({ simpleId: 'a', progress: 0.4, lastReadDate: 80 }))
    await store.apply('owner', book({ simpleId: 'b', progress: 0.1, lastReadDate: 90 }))
    expect(await store.read('owner')).toEqual([
      { simpleId: 'a', lastReadDate: 80 },
      { simpleId: 'b', lastReadDate: 90 },
    ])
    await store.remove('owner', 'a')
    expect(await store.read('owner')).toEqual([{ simpleId: 'b', lastReadDate: 90 }])
    expect(await store.read('other')).toBeNull()
  })
})

describe('pickStoredColdStart', () => {
  const now = 100_000

  it('resumes the only recent in-progress book and ignores a missing record', () => {
    expect(pickStoredColdStart(null, now)).toBeNull()
    expect(pickStoredColdStart([], now)).toBeNull()
    expect(
      pickStoredColdStart([{ simpleId: 'one', lastReadDate: now - 60 * 60 * 1000 }], now)?.simpleId,
    ).toBe('one')
    expect(
      pickStoredColdStart(
        [
          { simpleId: 'a', lastReadDate: now - 1000 },
          { simpleId: 'b', lastReadDate: now - 2000 },
        ],
        now,
      ),
    ).toBeNull()
    expect(
      pickStoredColdStart([{ simpleId: 'old', lastReadDate: now - COLD_START_RESUME_MS }], now),
    ).toBeNull()
  })
})
