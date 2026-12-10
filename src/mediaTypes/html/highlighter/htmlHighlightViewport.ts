import { isReflowableContentRange } from '@foxycape/core/kernal/ContentRange'
import { getElementByNameAndIndex } from '@foxycape/core/kernal/html/finder'
import { htmlMarkRangeLookup } from '@/mediaTypes/html/marker/HtmlTextHighlighter'
import { pickResolvableHtmlContentRange } from '@/mediaTypes/html/marker/htmlMarkLocation'
import { intersectRect, type EdgeRect } from '@foxycape/core/kernal/html/geometry'
import type { HighlightItem } from '@/services/mark/IHighlighter'
import type { WritingMode } from '@foxycape/core/kernal/types'

export type HighlightBandHit = 'paint' | 'keep' | 'outside'

export const HIGHLIGHT_YIELD_BATCH = 20
/** Viewport culling is cheaper than Range#getClientRects, so use it for any non-empty list. */
export const HIGHLIGHT_VIEWPORT_THRESHOLD = 0

export const shouldYieldHighlightBatch = (index: number) =>
  (index + 1) % HIGHLIGHT_YIELD_BATCH === 0

export const shouldUseHighlightViewport = (itemCount: number) =>
  itemCount > HIGHLIGHT_VIEWPORT_THRESHOLD

export const viewportBandKey = (viewport: EdgeRect) =>
  `${Math.round(viewport.left)},${Math.round(viewport.top)},${Math.round(viewport.right)},${Math.round(viewport.bottom)}`

export const shouldRemeasureHighlight = (
  isPainted: boolean,
  remeasure: boolean,
  viewportMoved: boolean,
) => !isPainted || remeasure || viewportMoved

export const rangeRectsIntersectViewport = (
  rects: ArrayLike<{
    left: number
    top: number
    right: number
    bottom: number
    width: number
    height: number
  }>,
  viewport: EdgeRect,
): boolean => {
  for (let i = 0; i < rects.length; i++) {
    const rect = rects[i]
    if (rect.width <= 0 && rect.height <= 0) {
      continue
    }
    if (intersectRect(viewport, clientRectToEdge(rect))) {
      return true
    }
  }
  return false
}

export const clientRectToEdge = (rect: {
  left: number
  top: number
  right: number
  bottom: number
}): EdgeRect => ({
  left: rect.left,
  top: rect.top,
  right: rect.right,
  bottom: rect.bottom,
})

export const expandEdgeRect = (rect: EdgeRect, padX: number, padY: number): EdgeRect => ({
  left: rect.left - padX,
  top: rect.top - padY,
  right: rect.right + padX,
  bottom: rect.bottom + padY,
})

export const unionEdgeRects = (a: EdgeRect, b: EdgeRect): EdgeRect => ({
  left: Math.min(a.left, b.left),
  top: Math.min(a.top, b.top),
  right: Math.max(a.right, b.right),
  bottom: Math.max(a.bottom, b.bottom),
})

export const buildHighlightBands = (
  viewport: EdgeRect,
  writingMode: WritingMode,
): { paintBand: EdgeRect; unloadBand: EdgeRect } => {
  const width = Math.max(1, viewport.right - viewport.left)
  const height = Math.max(1, viewport.bottom - viewport.top)
  const isVertical = writingMode === 'vertical-lr' || writingMode === 'vertical-rl'
  const paintPadX = isVertical ? width : 0
  const paintPadY = isVertical ? 0 : height
  return {
    paintBand: expandEdgeRect(viewport, paintPadX, paintPadY),
    unloadBand: expandEdgeRect(viewport, paintPadX * 1.5, paintPadY * 1.5),
  }
}

export const resolveHighlightBandHit = (
  union: EdgeRect,
  paintBand: EdgeRect,
  unloadBand: EdgeRect,
): HighlightBandHit => {
  if (intersectRect(paintBand, union)) {
    return 'paint'
  }
  if (intersectRect(unloadBand, union)) {
    return 'keep'
  }
  return 'outside'
}

const resolveReflowableAnchorUnion = (
  root: Element,
  range: { start: { tagName: string; tagIndex: number }; end: { tagName: string; tagIndex: number } },
): EdgeRect | null => {
  const startEl = getElementByNameAndIndex(
    root,
    range.start.tagName,
    range.start.tagIndex,
    htmlMarkRangeLookup,
  )
  if (!startEl) {
    return null
  }
  const start = clientRectToEdge(startEl.getBoundingClientRect())
  const sameAnchor =
    range.start.tagName === range.end.tagName && range.start.tagIndex === range.end.tagIndex
  if (sameAnchor) {
    return start
  }
  const endEl = getElementByNameAndIndex(
    root,
    range.end.tagName,
    range.end.tagIndex,
    htmlMarkRangeLookup,
  )
  if (!endEl) {
    return start
  }
  return unionEdgeRects(start, clientRectToEdge(endEl.getBoundingClientRect()))
}

export const isLiveRangeInRoot = (range: Range, root: Element): boolean => {
  const node = range.startContainer
  return !!node?.isConnected && root.contains(node)
}

export const resolveItemAnchorUnion = (item: HighlightItem, root: Element): EdgeRect | null => {
  if (item.contentRange && isReflowableContentRange(item.contentRange)) {
    const picked = pickResolvableHtmlContentRange(root, item)
    if (picked) {
      return resolveReflowableAnchorUnion(root, picked)
    }
    return null
  }
  if (item.ranges?.length) {
    let union: EdgeRect | null = null
    for (const range of item.ranges) {
      if (!isLiveRangeInRoot(range, root)) {
        continue
      }
      const edge = clientRectToEdge(range.getBoundingClientRect())
      union = union ? unionEdgeRects(union, edge) : edge
    }
    return union
  }
  if (item.range && isLiveRangeInRoot(item.range, root)) {
    return clientRectToEdge(item.range.getBoundingClientRect())
  }
  return null
}

export const filterRectsIntersectingBand = (rects: ArrayLike<DOMRect>, band: EdgeRect): DOMRect[] => {
  const out: DOMRect[] = []
  for (let i = 0; i < rects.length; i++) {
    const rect = rects[i]
    if (intersectRect(band, clientRectToEdge(rect))) {
      out.push(rect)
    }
  }
  return out
}
