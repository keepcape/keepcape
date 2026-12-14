import { groupIntoRows } from './bookshelfGridLayout'
import type { BookshelfItem } from './types'

/** Group title row (`h-7`). */
export const IMPORT_GROUP_HEADER_REM = 1.75

export type ImportGroupId = 'today' | 'yesterday' | 'week' | 'month' | 'before'

export type ImportGroup = {
  id: ImportGroupId
  items: BookshelfItem[]
  year: number
  month: number
}

export type ImportScrollerRow = {
  id: string
  type: 'header' | 'books'
  size: number
  items: BookshelfItem[]
  groupId: ImportGroupId
  year: number
  month: number
  /** Books in this date group. Header rows carry the group total; book rows leave it at 0. */
  count: number
}

export type GroupedScrollAnchor = {
  key: string
  fraction: number
}

export type StickyImportGroup = {
  row: ImportScrollerRow
  /** Negative when the next group header pushes this title upward. */
  offset: number
}

const GROUP_ORDER: readonly ImportGroupId[] = ['today', 'yesterday', 'week', 'month', 'before']

const startOfLocalDay = (time: number) => {
  const date = new Date(time)
  date.setHours(0, 0, 0, 0)
  return date
}

/** Same calendar day, shifted by whole months, clamped to the target month's last day. */
const shiftCalendarMonths = (date: Date, months: number) => {
  const next = new Date(date)
  const day = next.getDate()
  next.setDate(1)
  next.setMonth(next.getMonth() + months)
  const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
  next.setDate(Math.min(day, lastDay))
  return next
}

export const importGroupBoundaries = (now: number) => {
  const today = startOfLocalDay(now)
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  const weekStart = new Date(today)
  weekStart.setDate(weekStart.getDate() - 6)
  const monthStart = shiftCalendarMonths(today, -1)
  return {
    today: today.getTime(),
    yesterday: yesterday.getTime(),
    weekStart: weekStart.getTime(),
    monthStart: monthStart.getTime(),
    beforeYear: monthStart.getFullYear(),
    beforeMonth: monthStart.getMonth() + 1,
  }
}

export const groupImportedBooks = (
  items: readonly BookshelfItem[],
  now = Date.now(),
): ImportGroup[] => {
  const bounds = importGroupBoundaries(now)
  const buckets = new Map<ImportGroupId, BookshelfItem[]>(
    GROUP_ORDER.map((id) => [id, []]),
  )
  const sorted = items
    .filter((item) => item.importDate != null)
    .slice()
    .sort((left, right) => (right.importDate ?? 0) - (left.importDate ?? 0))
  for (const item of sorted) {
    const time = item.importDate ?? 0
    let id: ImportGroupId = 'before'
    if (time >= bounds.today) {
      id = 'today'
    } else if (time >= bounds.yesterday) {
      id = 'yesterday'
    } else if (time >= bounds.weekStart) {
      id = 'week'
    } else if (time >= bounds.monthStart) {
      id = 'month'
    }
    buckets.get(id)?.push(item)
  }
  const groups: ImportGroup[] = []
  for (const id of GROUP_ORDER) {
    const groupItems = buckets.get(id) ?? []
    if (groupItems.length === 0) {
      continue
    }
    groups.push({
      id,
      items: groupItems,
      year: bounds.beforeYear,
      month: bounds.beforeMonth,
    })
  }
  return groups
}

export const buildImportScrollerRows = (
  items: readonly BookshelfItem[],
  columnCount: number,
  bookRowSize: number,
  headerSize: number,
  now = Date.now(),
): ImportScrollerRow[] => {
  const rows: ImportScrollerRow[] = []
  for (const group of groupImportedBooks(items, now)) {
    rows.push({
      id: `header-${group.id}`,
      type: 'header',
      size: headerSize,
      items: [],
      groupId: group.id,
      year: group.year,
      month: group.month,
      count: group.items.length,
    })
    const bookRows = groupIntoRows(group.items, columnCount)
    bookRows.forEach((row, index) => {
      rows.push({
        id: `${group.id}-row-${index}`,
        type: 'books',
        size: bookRowSize,
        items: row.items,
        groupId: group.id,
        year: group.year,
        month: group.month,
        count: 0,
      })
    })
  }
  return rows
}

const rowAnchorKey = (row: Pick<ImportScrollerRow, 'id' | 'type' | 'items'>) =>
  row.type === 'books' ? (row.items[0]?.simpleId || row.id) : row.id

export const captureGroupedScrollAnchor = (
  scrollTop: number,
  rows: readonly ImportScrollerRow[],
  leading = 0,
): GroupedScrollAnchor | null => {
  if (rows.length === 0) {
    return null
  }
  let offset = Math.max(0, leading)
  const y = Math.max(0, scrollTop)
  if (y <= offset) {
    const first = rows[0]
    return first ? { key: rowAnchorKey(first), fraction: 0 } : null
  }
  for (const row of rows) {
    const size = Math.max(1, row.size)
    if (y < offset + size) {
      return {
        key: rowAnchorKey(row),
        fraction: (y - offset) / size,
      }
    }
    offset += size
  }
  const last = rows[rows.length - 1]
  if (!last) {
    return null
  }
  return { key: rowAnchorKey(last), fraction: 1 }
}

export const scrollTopForGroupedAnchor = (
  anchor: GroupedScrollAnchor,
  rows: readonly ImportScrollerRow[],
  leading = 0,
): number => {
  let offset = Math.max(0, leading)
  for (const row of rows) {
    const size = Math.max(1, row.size)
    const containsBook =
      row.type === 'books' && row.items.some((item) => item.simpleId === anchor.key)
    if (row.id === anchor.key || rowAnchorKey(row) === anchor.key || containsBook) {
      const atRowStart = rowAnchorKey(row) === anchor.key || row.id === anchor.key
      if (!atRowStart) {
        return offset
      }
      const fraction = Math.min(1, Math.max(0, anchor.fraction))
      return offset + fraction * size
    }
    offset += size
  }
  return offset
}

/** Floating group title for the imported list. Hidden while that group's own header is still at the top. */
export const stickyImportGroup = (
  rows: readonly ImportScrollerRow[],
  scrollTop: number,
  leading = 0,
): StickyImportGroup | null => {
  if (rows.length === 0) {
    return null
  }
  const y = Math.max(0, scrollTop - Math.max(0, leading))
  let cursor = 0
  let current: ImportScrollerRow | null = null
  let currentStart = 0
  let nextStart = -1
  for (const row of rows) {
    if (row.type === 'header') {
      if (cursor <= y) {
        current = row
        currentStart = cursor
        nextStart = -1
      } else if (current && nextStart < 0) {
        nextStart = cursor
      }
    }
    cursor += row.size
  }
  if (!current) {
    return null
  }
  const headerSize = current.size
  if (y < currentStart + headerSize) {
    return null
  }
  let offset = 0
  if (nextStart >= 0) {
    const overlap = y + headerSize - nextStart
    if (overlap > 0) {
      offset = -overlap
    }
  }
  return { row: current, offset }
}
