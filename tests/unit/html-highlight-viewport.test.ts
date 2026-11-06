import { describe, expect, it } from 'vitest'
import {
  buildHighlightBands,
  expandEdgeRect,
  HIGHLIGHT_VIEWPORT_THRESHOLD,
  isLiveRangeInRoot,
  rangeRectsIntersectViewport,
  resolveHighlightBandHit,
  shouldRemeasureHighlight,
  shouldUseHighlightViewport,
  unionEdgeRects,
  viewportBandKey,
} from '@/mediaTypes/html/highlighter/htmlHighlightViewport'

const box = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
})

describe('htmlHighlightViewport', () => {
  it('expands a rect by padding', () => {
    expect(expandEdgeRect(box(10, 20, 30, 40), 2, 5)).toEqual(box(8, 15, 32, 45))
  })

  it('unions two rects', () => {
    expect(unionEdgeRects(box(0, 0, 10, 10), box(8, 20, 12, 30))).toEqual(box(0, 0, 12, 30))
  })

  it('builds one-screen paint and 1.5-screen unload bands on the block axis', () => {
    const viewport = box(0, 0, 200, 100)
    const horizontal = buildHighlightBands(viewport, 'horizontal-tb')
    expect(horizontal.paintBand).toEqual(box(0, -100, 200, 200))
    expect(horizontal.unloadBand).toEqual(box(0, -150, 200, 250))

    const vertical = buildHighlightBands(viewport, 'vertical-rl')
    expect(vertical.paintBand).toEqual(box(-200, 0, 400, 100))
    expect(vertical.unloadBand).toEqual(box(-300, 0, 500, 100))
  })

  it('uses viewport mode for any non-empty item list', () => {
    expect(shouldUseHighlightViewport(HIGHLIGHT_VIEWPORT_THRESHOLD)).toBe(false)
    expect(shouldUseHighlightViewport(HIGHLIGHT_VIEWPORT_THRESHOLD + 1)).toBe(true)
  })

  it('keys a viewport band by rounded edges', () => {
    expect(viewportBandKey(box(0.4, 10.6, 200.2, 100.8))).toBe('0,11,200,101')
  })

  it('remeasures when unpainted, forced, or the viewport moved', () => {
    expect(shouldRemeasureHighlight(true, false, false)).toBe(false)
    expect(shouldRemeasureHighlight(false, false, false)).toBe(true)
    expect(shouldRemeasureHighlight(true, true, false)).toBe(true)
    expect(shouldRemeasureHighlight(true, false, true)).toBe(true)
  })

  it('detects whether any range rect intersects the viewport', () => {
    const viewport = box(0, 0, 100, 200)
    expect(rangeRectsIntersectViewport([{ left: 10, top: 20, right: 40, bottom: 40, width: 30, height: 20 }], viewport)).toBe(true)
    expect(rangeRectsIntersectViewport([{ left: 10, top: 300, right: 40, bottom: 320, width: 30, height: 20 }], viewport)).toBe(false)
    expect(rangeRectsIntersectViewport([{ left: 10, top: 20, right: 40, bottom: 40, width: 0, height: 0 }], viewport)).toBe(false)
  })

  it('classifies paint / keep / outside', () => {
    const paintBand = box(0, 0, 100, 100)
    const unloadBand = box(0, -50, 100, 150)
    expect(resolveHighlightBandHit(box(10, 10, 20, 20), paintBand, unloadBand)).toBe('paint')
    expect(resolveHighlightBandHit(box(10, 120, 20, 130), paintBand, unloadBand)).toBe('keep')
    expect(resolveHighlightBandHit(box(10, 200, 20, 210), paintBand, unloadBand)).toBe('outside')
  })

  it('accepts only ranges that still live under the current root', () => {
    const root = document.createElement('div')
    const text = document.createTextNode('hello')
    root.appendChild(text)
    document.body.appendChild(root)
    const range = document.createRange()
    range.setStart(text, 0)
    range.setEnd(text, 5)
    expect(isLiveRangeInRoot(range, root)).toBe(true)

    const foreign = document.createElement('div')
    expect(isLiveRangeInRoot(range, foreign)).toBe(false)

    root.remove()
    expect(isLiveRangeInRoot(range, root)).toBe(false)
  })
})
