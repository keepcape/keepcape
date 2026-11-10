import { describe, expect, it } from 'vitest'
import {
  applyFrozenGridLayout,
  captureBookshelfScrollAnchor,
  CARD_CHROME_HEIGHT_REM,
  computeBookshelfGridLayout,
  computeBookshelfListColumnCount,
  computeBookshelfListItemSize,
  computeBookshelfListRowGap,
  COVER_ASPECT,
  MAX_ITEM_WIDTH,
  groupIntoRows,
  ITEM_SIZE_SLACK_REM,
  LIST_ITEM_SIZE_SLACK_REM,
  LIST_ROW_BODY_HEIGHT_REM,
  remToPx,
  resolveBookshelfGaps,
  resolveRootFontSize,
  ROOT_FONT_SIZE_FALLBACK,
  scrollTopForBookshelfAnchor,
  snapshotBookshelfScroller,
} from '@/bookshelf/bookshelfGridLayout'

describe('resolveBookshelfGaps', () => {
  it('uses the mobile floor at 0 and interpolates toward 768', () => {
    expect(resolveBookshelfGaps(0)).toEqual({ colGap: 4, rowGap: 4, padX: 12 })
    const phone = resolveBookshelfGaps(384)
    expect(phone.colGap).toBeGreaterThan(4)
    expect(phone.colGap).toBeLessThan(10)
  })

  it('hits the named breakpoints', () => {
    expect(resolveBookshelfGaps(768)).toEqual({ colGap: 10, rowGap: 10, padX: 16 })
    expect(resolveBookshelfGaps(1366)).toEqual({ colGap: 24, rowGap: 22, padX: 20 })
    expect(resolveBookshelfGaps(1536)).toEqual({ colGap: 28, rowGap: 26, padX: 24 })
    expect(resolveBookshelfGaps(1920)).toEqual({ colGap: 36, rowGap: 32, padX: 28 })
    expect(resolveBookshelfGaps(2560)).toEqual({ colGap: 48, rowGap: 40, padX: 36 })
  })

  it('interpolates between 768 and 1366, and holds after 2560', () => {
    const mid = resolveBookshelfGaps((768 + 1366) / 2)
    expect(mid.colGap).toBeCloseTo(17)
    expect(mid.rowGap).toBeCloseTo(16)
    expect(resolveBookshelfGaps(3200)).toEqual({ colGap: 48, rowGap: 40, padX: 36 })
  })
})

describe('computeBookshelfGridLayout', () => {
  it('enforces minimum columns by width', () => {
    expect(computeBookshelfGridLayout(199).columnCount).toBe(1)
    expect(computeBookshelfGridLayout(200).columnCount).toBeGreaterThanOrEqual(2)
    expect(computeBookshelfGridLayout(371).columnCount).toBe(2)
    expect(computeBookshelfGridLayout(374).columnCount).toBe(3)
    expect(computeBookshelfGridLayout(375).columnCount).toBeGreaterThanOrEqual(3)
    expect(computeBookshelfGridLayout(768).columnCount).toBeGreaterThanOrEqual(3)
  })

  it('uses a larger column gap on a 1920px shelf than on 768px', () => {
    const compact = computeBookshelfGridLayout(768)
    const wide = computeBookshelfGridLayout(1920)
    expect(wide.colGap).toBeGreaterThan(compact.colGap)
    expect(wide.rowGap).toBeGreaterThan(compact.rowGap)
    expect(wide.columnCount).toBeGreaterThan(compact.columnCount)
  })

  it('adds a column at 768px so side padding stays at the designed inset', () => {
    const layout = computeBookshelfGridLayout(768)
    expect(layout.columnCount).toBe(5)
    expect(layout.cellWidth).toBeCloseTo(139.2)
    expect(layout.padX).toBeCloseTo(16)
    expect(layout.colGap).toBeCloseTo(10)
  })

  it('adds a column at 600px instead of leaving wide side gaps', () => {
    const layout = computeBookshelfGridLayout(600)
    const base = resolveBookshelfGaps(600)
    expect(layout.columnCount).toBe(4)
    expect(layout.padX).toBeCloseTo(base.padX)
    expect(layout.cellWidth).toBeLessThanOrEqual(MAX_ITEM_WIDTH)
  })

  it('keeps the 1920px column count when covers already fit under the max width', () => {
    const layout = computeBookshelfGridLayout(1920)
    expect(layout.columnCount).toBe(10)
    expect(layout.colGap).toBeCloseTo(36)
    expect(layout.padX).toBeCloseTo(28)
    expect(layout.cellWidth).toBeCloseTo(154)
  })

  it('keeps side padding on the designed curve from the three-column minimum upward', () => {
    for (let width = 375; width <= 2600; width += 1) {
      const layout = computeBookshelfGridLayout(width)
      const base = resolveBookshelfGaps(width)
      expect(layout.cellWidth).toBeLessThanOrEqual(MAX_ITEM_WIDTH)
      expect(layout.padX).toBeCloseTo(base.padX)
    }
  })

  it('keeps column count when rem grows and sizes the row for the current root font', () => {
    const width = 375
    const desktop = computeBookshelfGridLayout(width, 16)
    const handheld = computeBookshelfGridLayout(width, 18)
    expect(resolveRootFontSize()).toBe(ROOT_FONT_SIZE_FALLBACK)
    expect(handheld.columnCount).toBe(desktop.columnCount)
    expect(handheld.cellWidth).toBe(desktop.cellWidth)
    expect(handheld.itemSize).toBeGreaterThan(desktop.itemSize)
    expect(handheld.itemSize).toBe(
      Math.ceil(
        handheld.cellWidth * COVER_ASPECT +
          remToPx(CARD_CHROME_HEIGHT_REM, 18) +
          handheld.rowGap +
          remToPx(ITEM_SIZE_SLACK_REM, 18),
      ),
    )
    expect(desktop.itemSize).toBe(
      Math.ceil(
        desktop.cellWidth * COVER_ASPECT +
          remToPx(CARD_CHROME_HEIGHT_REM, 16) +
          desktop.rowGap +
          remToPx(ITEM_SIZE_SLACK_REM, 16),
      ),
    )
  })

  it('sizes list rows from the list cover rem and current root font', () => {
    expect(computeBookshelfListRowGap(8)).toBe(4)
    expect(computeBookshelfListRowGap(22)).toBe(11)
    expect(computeBookshelfListItemSize(8, 16)).toBe(
      Math.ceil(
        remToPx(LIST_ROW_BODY_HEIGHT_REM, 16) +
          computeBookshelfListRowGap(8) +
          remToPx(LIST_ITEM_SIZE_SLACK_REM, 16),
      ),
    )
    expect(computeBookshelfListItemSize(8, 18)).toBe(
      Math.ceil(
        remToPx(LIST_ROW_BODY_HEIGHT_REM, 18) +
          computeBookshelfListRowGap(8) +
          remToPx(LIST_ITEM_SIZE_SLACK_REM, 18),
      ),
    )
    expect(computeBookshelfListItemSize(8, 18)).toBeGreaterThan(computeBookshelfListItemSize(8, 16))
  })
})

describe('frozen bookshelf scroller', () => {
  it('keeps column count and item size while live cell metrics can change', () => {
    const start = computeBookshelfGridLayout(1200)
    const live = computeBookshelfGridLayout(800)
    const frozen = snapshotBookshelfScroller(start, 2, 140)
    const next = applyFrozenGridLayout(live, frozen)
    expect(next.columnCount).toBe(start.columnCount)
    expect(next.itemSize).toBe(start.itemSize)
    expect(next.cellWidth).toBe(live.cellWidth)
    expect(next.colGap).toBe(live.colGap)
    expect(applyFrozenGridLayout(live, null)).toEqual(live)
  })
})

describe('groupIntoRows', () => {
  it('groups items into rows by column count', () => {
    const items = [1, 2, 3, 4, 5]
    expect(groupIntoRows(items, 2)).toEqual([
      { id: 'row-0', items: [1, 2] },
      { id: 'row-2', items: [3, 4] },
      { id: 'row-4', items: [5] },
    ])
  })

  it('falls back to a single column when column count is invalid', () => {
    expect(groupIntoRows(['a', 'b'], 0)).toEqual([
      { id: 'row-0', items: ['a'] },
      { id: 'row-1', items: ['b'] },
    ])
  })
})

describe('computeBookshelfListColumnCount', () => {
  it('stays on one column when multi-column is off', () => {
    expect(computeBookshelfListColumnCount(1920)).toBe(1)
    expect(computeBookshelfListColumnCount(2560, false)).toBe(1)
  })

  it('steps from 1 to 4 columns at laptop / FHD / QHD widths', () => {
    expect(computeBookshelfListColumnCount(1365, true)).toBe(1)
    expect(computeBookshelfListColumnCount(1366, true)).toBe(2)
    expect(computeBookshelfListColumnCount(1919, true)).toBe(2)
    expect(computeBookshelfListColumnCount(1920, true)).toBe(3)
    expect(computeBookshelfListColumnCount(2559, true)).toBe(3)
    expect(computeBookshelfListColumnCount(2560, true)).toBe(4)
  })
})

describe('bookshelf scroll anchor', () => {
  it('keeps the first visible item when switching grid rows to a single list column', () => {
    const anchor = captureBookshelfScrollAnchor(5 * 200, 200, 4)
    expect(anchor).toEqual({ itemIndex: 20, rowFraction: 0 })
    expect(scrollTopForBookshelfAnchor(anchor, 120, 1)).toBe(20 * 120)
  })

  it('maps a list item back to the grid row that contains it', () => {
    const anchor = captureBookshelfScrollAnchor(21 * 120, 120, 1)
    expect(anchor.itemIndex).toBe(21)
    expect(scrollTopForBookshelfAnchor(anchor, 200, 4)).toBe(5 * 200)
  })

  it('preserves the intra-row offset when column count changes', () => {
    const anchor = captureBookshelfScrollAnchor(5.25 * 200, 200, 1)
    expect(anchor.itemIndex).toBe(5)
    expect(anchor.rowFraction).toBeCloseTo(0.25)
    expect(scrollTopForBookshelfAnchor(anchor, 100, 2)).toBeCloseTo(2.25 * 100)
  })

  it('keeps the same row when a leading spacer sits above the first item', () => {
    const leading = 12
    const anchor = captureBookshelfScrollAnchor(leading + 5.95 * 200, 200, 4, leading)
    expect(anchor.itemIndex).toBe(20)
    expect(anchor.rowFraction).toBeCloseTo(0.95)
    expect(scrollTopForBookshelfAnchor(anchor, 120, 1, leading)).toBeCloseTo(leading + 20.95 * 120)
  })
})
