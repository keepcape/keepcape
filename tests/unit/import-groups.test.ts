import { describe, expect, it } from 'vitest'
import {
  buildImportScrollerRows,
  captureGroupedScrollAnchor,
  groupImportedBooks,
  scrollTopForGroupedAnchor,
  stickyImportGroup,
} from '@/bookshelf/importGroups'
import type { BookshelfItem } from '@/bookshelf/types'

const at = (year: number, month: number, day: number, hour = 12) =>
  new Date(year, month - 1, day, hour).getTime()

const now = at(2026, 11, 11, 15)

const book = (simpleId: string, importDate?: number): BookshelfItem => ({
  simpleId,
  fileName: `${simpleId}.epub`,
  importDate,
})

describe('groupImportedBooks', () => {
  it('splits imports into exclusive date groups and names the remainder by month', () => {
    const groups = groupImportedBooks(
      [
        book('undated'),
        book('today', at(2026, 11, 11, 8)),
        book('today-later', at(2026, 11, 11, 18)),
        book('yesterday', at(2026, 11, 10, 23)),
        book('week-start', at(2026, 11, 5, 0)),
        book('week-end', at(2026, 11, 9, 20)),
        book('before-week', at(2026, 11, 4, 23)),
        book('month-start', at(2026, 10, 11, 0)),
        book('older', at(2026, 10, 10, 23)),
      ],
      now,
    )

    expect(groups.map((group) => group.id)).toEqual([
      'today',
      'yesterday',
      'week',
      'month',
      'before',
    ])
    expect(groups.map((group) => group.items.map((item) => item.simpleId))).toEqual([
      ['today-later', 'today'],
      ['yesterday'],
      ['week-end', 'week-start'],
      ['before-week', 'month-start'],
      ['older'],
    ])
    expect(groups.find((group) => group.id === 'before')).toMatchObject({
      year: 2026,
      month: 10,
    })
  })

  it('omits empty groups', () => {
    const groups = groupImportedBooks([book('older', at(2024, 1, 1))], now)
    expect(groups.map((group) => group.id)).toEqual(['before'])
    expect(groups[0]).toMatchObject({ year: 2026, month: 10 })
  })

  it('clamps the month boundary when the same day does not exist', () => {
    const groups = groupImportedBooks([book('edge', at(2026, 2, 27))], at(2026, 3, 31, 12))
    expect(groups[0]?.id).toBe('before')
    expect(groups[0]).toMatchObject({ year: 2026, month: 2 })
  })

  it('stores the group size on header rows', () => {
    const items = [
      book('later', at(2026, 11, 11, 18)),
      book('earlier', at(2026, 11, 11, 8)),
      book('yesterday', at(2026, 11, 10)),
    ]
    const rows = buildImportScrollerRows(items, 2, 100, 36, now)
    expect(
      rows
        .filter((row) => row.type === 'header')
        .map((row) => ({ id: row.groupId, count: row.count })),
    ).toEqual([
      { id: 'today', count: 2 },
      { id: 'yesterday', count: 1 },
    ])
    expect(rows.filter((row) => row.type === 'books').every((row) => row.count === 0)).toBe(true)
  })

  it('finds the same book after the row width changes', () => {
    const items = [
      book('later', at(2026, 11, 11, 18)),
      book('earlier', at(2026, 11, 11, 8)),
      book('yesterday', at(2026, 11, 10)),
    ]
    const wide = buildImportScrollerRows(items, 2, 100, 36, now)
    const narrow = buildImportScrollerRows(items, 1, 120, 36, now)
    const anchor = captureGroupedScrollAnchor(12 + 36 + 100 + 10, wide, 12)
    expect(anchor?.key).toBe('header-yesterday')
    expect(scrollTopForGroupedAnchor(anchor!, narrow, 12)).toBe(12 + 36 + 120 + 120 + 10)
  })

  it('pins a group title after its header scrolls away and lets the next header push it', () => {
    const items = [
      book('later', at(2026, 11, 11, 18)),
      book('earlier', at(2026, 11, 11, 8)),
      book('yesterday', at(2026, 11, 10)),
    ]
    const rows = buildImportScrollerRows(items, 2, 100, 36, now)
    expect(stickyImportGroup(rows, 12, 12)).toBeNull()
    expect(stickyImportGroup(rows, 12 + 36, 12)).toMatchObject({
      offset: 0,
      row: { groupId: 'today' },
    })
    expect(stickyImportGroup(rows, 12 + 136 - 10, 12)?.offset).toBe(-26)
    expect(stickyImportGroup(rows, 12 + 136, 12)).toBeNull()
  })
})
