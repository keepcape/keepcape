import { SWIPE_AXIS_LOCK_PX, shouldCommitSwipe } from '@/gestures/swipeCommit'

export const RAIL_SWIPE_AXIS_LOCK_PX = SWIPE_AXIS_LOCK_PX
export const RAIL_SWIPE_ANIMATION_MS = 280

const RAIL_SWIPE_BLOCKED_TARGET =
  'input, textarea, select, [role="dialog"], [data-id$="-dialog"], [data-id$="-drawer"], [data-id$="-sheet"], [data-id$="-sheet-panel"], [data-id="resource-detail-sidebar"], [data-id="resource-detail-panel"], [data-id="bookshelf-folder-tree"]'

export const clampRailSwipeProgress = (value: number) => Math.min(1, Math.max(0, value))

export const isRtlDirection = (element: HTMLElement | null) =>
  !!element && getComputedStyle(element).direction === 'rtl'

export const isTouchPointer = (event: PointerEvent) =>
  event.pointerType === 'touch' || event.pointerType === 'pen'

export const isRailSwipeBlockedTarget = (target: EventTarget | null) => {
  const el = target instanceof Element ? target : null
  return !!el?.closest(RAIL_SWIPE_BLOCKED_TARGET)
}

export type RailSwipeEdge = 'start' | 'end'

export const railSwipeOpenSign = (isRtl: boolean, edge: RailSwipeEdge = 'start') => {
  const startSign = isRtl ? -1 : 1
  return edge === 'end' ? -startSign : startSign
}

export const resolveRailSwipeProgress = (
  startProgress: number,
  deltaX: number,
  railWidth: number,
  isRtl: boolean,
  edge: RailSwipeEdge = 'start',
) => {
  const width = Math.max(1, railWidth)
  return clampRailSwipeProgress(startProgress + (railSwipeOpenSign(isRtl, edge) * deltaX) / width)
}

export const shouldCommitRailOpen = (input: {
  progress: number
  startProgress: number
  railWidth: number
  durationMs: number
  mode: 'open' | 'close'
}) => {
  const width = Math.max(1, input.railWidth)
  const distance = (input.progress - input.startProgress) * width
  const committed = shouldCommitSwipe({
    distance,
    durationMs: input.durationMs,
    viewportLength: width,
  })
  if (input.mode === 'open') {
    return distance > 0 && committed
  }
  return !(distance < 0 && committed)
}

export const railSwipeTranslateX = (
  progress: number,
  isRtl: boolean,
  edge: RailSwipeEdge = 'start',
) => {
  const startHidden = isRtl ? 100 : -100
  const hidden = edge === 'end' ? -startHidden : startHidden
  return `${(1 - progress) * hidden}%`
}

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches
