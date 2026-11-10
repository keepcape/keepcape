export const COVER_ASPECT = 4 / 3
export const MAX_ITEM_WIDTH = 160
export const TARGET_ITEM_WIDTH = 140
/** Smallest cover width that is still worth an extra column instead of side padding. */
export const MIN_FILL_CELL_WIDTH = 110
export const ROOT_FONT_SIZE_FALLBACK = 16
/** Grid title + author + padding (`pt-1.5` + `leading-4` + `min-h-8` + `pb-1`). */
export const CARD_CHROME_HEIGHT_REM = 3.625
export const ITEM_SIZE_SLACK_REM = 0.5
/** List rows use a smaller slack so covers sit closer than grid cards. */
export const LIST_ITEM_SIZE_SLACK_REM = 0.25
/** List cover height (`h-33`). */
export const LIST_ROW_BODY_HEIGHT_REM = 8.25
/** Scroller `#before` spacer (`h-3`), matching the old viewport `pt-3`. */
export const BOOKSHELF_SCROLL_LEADING_REM = 0.75
export const MIN_TWO_COLUMN_WIDTH = 200
export const MIN_THREE_COLUMN_WIDTH = 375

export const resolveRootFontSize = (rootFontSize?: number) => {
  if (typeof rootFontSize === 'number' && Number.isFinite(rootFontSize) && rootFontSize > 0) {
    return rootFontSize
  }
  return ROOT_FONT_SIZE_FALLBACK
}

export const readRootFontSize = (
  root: Element | null = typeof document === 'undefined' ? null : document.documentElement,
) => {
  if (!root || typeof getComputedStyle === 'undefined') {
    return ROOT_FONT_SIZE_FALLBACK
  }
  const parsed = Number.parseFloat(getComputedStyle(root).fontSize)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : ROOT_FONT_SIZE_FALLBACK
}

export const remToPx = (rem: number, rootFontSize?: number) => rem * resolveRootFontSize(rootFontSize)

export const computeBookshelfListRowGap = (gridRowGap: number) =>
  Math.max(4, Math.round(gridRowGap * 0.5))

export const computeBookshelfListItemSize = (gridRowGap: number, rootFontSize?: number) =>
  Math.ceil(
    remToPx(LIST_ROW_BODY_HEIGHT_REM, rootFontSize) +
      computeBookshelfListRowGap(gridRowGap) +
      remToPx(LIST_ITEM_SIZE_SLACK_REM, rootFontSize),
  )

export type BookshelfListColumnStop = {
  minWidth: number
  columns: number
}

/**
 * List-mode columns when multi-column is on.
 * 1366: 2 cols (~650px each, typical laptop)
 * 1920: 3 cols (~620px each, FHD)
 * 2560: 4 cols (~620px each, QHD)
 */
export const BOOKSHELF_LIST_COLUMN_STOPS: readonly BookshelfListColumnStop[] = [
  { minWidth: 0, columns: 1 },
  { minWidth: 1366, columns: 2 },
  { minWidth: 1920, columns: 3 },
  { minWidth: 2560, columns: 4 },
]

export const computeBookshelfListColumnCount = (width: number, enabled = false) => {
  if (!enabled || width <= 0) {
    return 1
  }
  let columns = 1
  for (const stop of BOOKSHELF_LIST_COLUMN_STOPS) {
    if (width >= stop.minWidth) {
      columns = stop.columns
    }
  }
  return columns
}

const minColumnCount = (width: number) => {
  if (width >= MIN_THREE_COLUMN_WIDTH) {
    return 3
  }
  if (width >= MIN_TWO_COLUMN_WIDTH) {
    return 2
  }
  return 1
}

export type BookshelfGridGaps = {
  colGap: number
  rowGap: number
  padX: number
}

export type BookshelfGridLayout = BookshelfGridGaps & {
  columnCount: number
  cellWidth: number
  itemSize: number
}

export type FrozenBookshelfScroller = {
  columnCount: number
  itemSize: number
  listColumnCount: number
  listItemSize: number
}

export const snapshotBookshelfScroller = (
  layout: BookshelfGridLayout,
  listColumnCount: number,
  listItemSize: number,
): FrozenBookshelfScroller => ({
  columnCount: layout.columnCount,
  itemSize: layout.itemSize,
  listColumnCount,
  listItemSize,
})

export const applyFrozenGridLayout = (
  live: BookshelfGridLayout,
  frozen: FrozenBookshelfScroller | null,
): BookshelfGridLayout =>
  frozen ? { ...live, columnCount: frozen.columnCount, itemSize: frozen.itemSize } : live

type GapStop = {
  width: number
} & BookshelfGridGaps

const GAP_STOPS: readonly GapStop[] = [
  { width: 0, colGap: 4, rowGap: 4, padX: 12 },
  { width: 768, colGap: 10, rowGap: 10, padX: 16 },
  { width: 1366, colGap: 24, rowGap: 22, padX: 20 },
  { width: 1536, colGap: 28, rowGap: 26, padX: 24 },
  { width: 1920, colGap: 36, rowGap: 32, padX: 28 },
  { width: 2560, colGap: 48, rowGap: 40, padX: 36 },
]

const lerp = (from: number, to: number, t: number) => from + (to - from) * t

const mixGaps = (from: GapStop, to: GapStop, t: number): BookshelfGridGaps => ({
  colGap: lerp(from.colGap, to.colGap, t),
  rowGap: lerp(from.rowGap, to.rowGap, t),
  padX: lerp(from.padX, to.padX, t),
})

export const resolveBookshelfGaps = (width: number): BookshelfGridGaps => {
  const first = GAP_STOPS[0]
  const last = GAP_STOPS[GAP_STOPS.length - 1]
  if (!first || !last) {
    return { colGap: 4, rowGap: 4, padX: 12 }
  }
  if (width <= first.width) {
    return { colGap: first.colGap, rowGap: first.rowGap, padX: first.padX }
  }
  if (width >= last.width) {
    return { colGap: last.colGap, rowGap: last.rowGap, padX: last.padX }
  }
  for (let index = 1; index < GAP_STOPS.length; index += 1) {
    const next = GAP_STOPS[index]
    const previous = GAP_STOPS[index - 1]
    if (!next || !previous || width > next.width) {
      continue
    }
    const span = next.width - previous.width
    const t = span > 0 ? (width - previous.width) / span : 1
    return mixGaps(previous, next, t)
  }
  return { colGap: last.colGap, rowGap: last.rowGap, padX: last.padX }
}

export type BookshelfRow<T> = {
  id: string
  items: T[]
}

export type BookshelfScrollAnchor = {
  itemIndex: number
  rowFraction: number
}

export const captureBookshelfScrollAnchor = (
  scrollTop: number,
  itemSize: number,
  columnCount: number,
  leading = 0,
): BookshelfScrollAnchor => {
  const size = Math.max(1, itemSize)
  const columns = Math.max(1, columnCount)
  const rowProgress = Math.max(0, scrollTop - Math.max(0, leading)) / size
  const rowIndex = Math.floor(rowProgress)
  return {
    itemIndex: rowIndex * columns,
    rowFraction: rowProgress - rowIndex,
  }
}

export const scrollTopForBookshelfAnchor = (
  anchor: BookshelfScrollAnchor,
  itemSize: number,
  columnCount: number,
  leading = 0,
): number => {
  const size = Math.max(1, itemSize)
  const columns = Math.max(1, columnCount)
  const rowIndex = Math.floor(Math.max(0, anchor.itemIndex) / columns)
  const fraction = Math.min(1, Math.max(0, anchor.rowFraction))
  return Math.max(0, (rowIndex + fraction) * size + Math.max(0, leading))
}

export const groupIntoRows = <T>(items: readonly T[], columnCount: number): BookshelfRow<T>[] => {
  const cols = Math.max(1, columnCount)
  const rows: BookshelfRow<T>[] = []
  for (let index = 0; index < items.length; index += cols) {
    rows.push({
      id: `row-${index}`,
      items: items.slice(index, index + cols),
    })
  }
  return rows
}

const itemSizeForCell = (cellWidth: number, rowGap: number, rootFontSize?: number) =>
  Math.ceil(
    cellWidth * COVER_ASPECT +
      remToPx(CARD_CHROME_HEIGHT_REM, rootFontSize) +
      rowGap +
      remToPx(ITEM_SIZE_SLACK_REM, rootFontSize),
  )

export const computeBookshelfGridLayout = (
  width: number,
  rootFontSize = ROOT_FONT_SIZE_FALLBACK,
): BookshelfGridLayout => {
  const base = resolveBookshelfGaps(width)
  if (width <= 0) {
    return {
      columnCount: 1,
      cellWidth: TARGET_ITEM_WIDTH,
      ...base,
      itemSize: itemSizeForCell(TARGET_ITEM_WIDTH, base.rowGap, rootFontSize),
    }
  }

  const available = Math.max(0, width - base.padX * 2)
  const fitted = Math.max(
    1,
    Math.floor((available + base.colGap) / (TARGET_ITEM_WIDTH + base.colGap)),
  )
  const cellWidthAt = (columns: number) => {
    if (columns <= 1) {
      return available
    }
    return (available - base.colGap * (columns - 1)) / columns
  }
  let columnCount = Math.max(minColumnCount(width), fitted)
  while (
    cellWidthAt(columnCount) > MAX_ITEM_WIDTH &&
    cellWidthAt(columnCount + 1) >= MIN_FILL_CELL_WIDTH
  ) {
    columnCount += 1
  }
  const gapCount = Math.max(0, columnCount - 1)
  const minGaps = base.colGap * gapCount
  const stretched = columnCount === 1 ? available : (available - minGaps) / columnCount
  const cellWidth = Math.min(MAX_ITEM_WIDTH, Math.max(0, stretched))
  const leftover = Math.max(0, available - cellWidth * columnCount - minGaps)
  const maxColGap = base.colGap * 1.35

  let colGap = base.colGap
  let padX = base.padX
  if (leftover > 0 && gapCount > 0) {
    colGap = Math.min(maxColGap, base.colGap + leftover / gapCount)
    padX = base.padX + Math.max(0, available - cellWidth * columnCount - colGap * gapCount) / 2
  } else if (leftover > 0) {
    padX = base.padX + leftover / 2
  }

  const rowGap = base.colGap > 0 ? base.rowGap * (colGap / base.colGap) : base.rowGap

  return {
    columnCount,
    cellWidth,
    colGap,
    rowGap,
    padX,
    itemSize: itemSizeForCell(cellWidth, rowGap, rootFontSize),
  }
}
