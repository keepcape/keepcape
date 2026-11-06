import type { PageDirection } from '@foxycape/core/kernal'
import type {
  ILayoutGeometry,
  LayoutAxis,
  LayoutSign,
} from '@foxycape/core/mediaTypes/html/renderer/layout/geometry/ILayoutGeometry'

import {
  SWIPE_AXIS_LOCK_PX,
  SWIPE_FLICK_MIN_DISTANCE_PX,
  SWIPE_FLICK_MIN_SPEED,
  shouldCommitSwipe,
  type SwipeCommitInput,
} from '@/gestures/swipeCommit'

export type GestureAxisLock = 'undecided' | 'page' | 'orthogonal'

export const GESTURE_AXIS_LOCK_PX = SWIPE_AXIS_LOCK_PX
export const GESTURE_FLICK_MIN_DISTANCE_PX = SWIPE_FLICK_MIN_DISTANCE_PX
export const GESTURE_FLICK_MIN_SPEED = SWIPE_FLICK_MIN_SPEED
export const GESTURE_CLICK_SUPPRESS_MS = 400
export const GESTURE_NESTED_SCROLL_SLOP_PX = 1

let suppressClickFlipUntil = 0

export const markClickFlipSuppressed = (ms = GESTURE_CLICK_SUPPRESS_MS) => {
  suppressClickFlipUntil = Date.now() + ms
}

export const resetClickFlipSuppress = () => {
  suppressClickFlipUntil = 0
}

export const shouldSuppressClickFlip = () => Date.now() < suppressClickFlipUntil

export const resolveGestureAxisLock = (
  deltaX: number,
  deltaY: number,
  pageAxis: LayoutAxis,
  thresholdPx = GESTURE_AXIS_LOCK_PX,
): GestureAxisLock => {
  const axisX = Math.abs(deltaX)
  const axisY = Math.abs(deltaY)
  if (Math.max(axisX, axisY) < thresholdPx) {
    return 'undecided'
  }
  const isDominantY = axisY >= axisX
  const isPageY = pageAxis === 'y'
  return isDominantY === isPageY ? 'page' : 'orthogonal'
}

export const resolveSwipePageDirection = (
  signedDelta: number,
  pageSign: LayoutSign,
): PageDirection | undefined => {
  if (signedDelta === 0) {
    return undefined
  }
  return Math.sign(signedDelta) === -pageSign ? 'next' : 'previous'
}

export const shouldCommitGestureFlip = (input: SwipeCommitInput) =>
  shouldCommitSwipe(input)

export const canFlipPastNestedScroll = (input: {
  delta: number
  scrollOffset: number
  scrollSize: number
  clientSize: number
  slop?: number
}) => {
  const slop = input.slop ?? GESTURE_NESTED_SCROLL_SLOP_PX
  const maxScroll = Math.max(0, input.scrollSize - input.clientSize)
  const atStart = Math.abs(input.scrollOffset) <= slop
  const atEnd =
    input.scrollOffset >= maxScroll - slop || input.scrollOffset <= -(maxScroll - slop)
  if (input.delta > 0) {
    return atStart
  }
  if (input.delta < 0) {
    return atEnd
  }
  return false
}

export const toFollowTranslateCss = (signed: number, axis: LayoutAxis) =>
  axis === 'y' ? `translate3d(0,${signed}px,0)` : `translate3d(${signed}px,0,0)`

type FollowGeometry = Pick<
  ILayoutGeometry,
  'pageAxis' | 'getPageTranslateCss' | 'getSignedTranslateLength'
>

const parseUnsignedTargetTransform = (value: string | null) => {
  if (value == null || value === '') {
    return undefined
  }
  const length = Number.parseFloat(value)
  return Number.isFinite(length) ? length : undefined
}

/**
 * Official page offset is unsigned `data-target-transform`.
 * Style is the signed CSS write and can still be 0 / LTR leftover after the layout split.
 */
export const readFollowStartTranslate = (
  element: HTMLElement,
  geometry: FollowGeometry,
) => {
  const unsigned = parseUnsignedTargetTransform(element.getAttribute('data-target-transform'))
  if (unsigned != null) {
    return geometry.getSignedTranslateLength(unsigned)
  }
  return readSignedStyleTranslate(element, geometry.pageAxis)
}

export const resolveFollowStartCss = (
  targetTransform: string | null,
  signed: number,
  geometry: FollowGeometry,
) => {
  const unsigned = parseUnsignedTargetTransform(targetTransform)
  if (unsigned != null) {
    return geometry.getPageTranslateCss(unsigned)
  }
  return toFollowTranslateCss(signed, geometry.pageAxis)
}

/**
 * Iframe touch coordinates stay still once the parent transform follows the finger.
 * Add the already-painted follow offset so the page does not snap back every move.
 */
export const resolveFollowDelta = (
  rawDelta: number,
  isIframeEvent: boolean,
  paintedTranslate: number,
  startTranslate: number,
) => {
  if (!isIframeEvent) {
    return rawDelta
  }
  return rawDelta + (paintedTranslate - startTranslate)
}

export const isIframeTouchEvent = (event: TouchEvent) => !!event.view?.frameElement

export const readSignedStyleTranslate = (element: HTMLElement, axis: LayoutAxis) => {
  const transform = element.style.transform?.trim()
  if (!transform || transform === 'none') {
    return 0
  }
  const start = transform.indexOf('(')
  const end = transform.lastIndexOf(')')
  if (start < 0 || end <= start) {
    return 0
  }
  const match = transform.slice(start + 1, end).match(/-?\d*\.?\d+/g)
  if (!match || match.length === 0) {
    return 0
  }
  if (axis === 'y') {
    if (transform.toLowerCase().startsWith('translatey')) {
      return Number.parseFloat(match[0]) || 0
    }
    return Number.parseFloat(match[1] ?? '0') || 0
  }
  return Number.parseFloat(match[0]) || 0
}

export const readTouchClientPoint = (event: TouchEvent) => {
  const touch = event.targetTouches[0] ?? event.changedTouches[0]
  return {
    x: touch?.clientX ?? 0,
    y: touch?.clientY ?? 0,
  }
}
