import type { ILayoutGeometry, LayoutSign } from '@foxycape/core/mediaTypes/html/renderer/layout/geometry/ILayoutGeometry'
import {
  fromLogicalScrollLeft,
  toLogicalScrollLeft,
  type ScrollLeftSign,
} from '@foxycape/core/mediaTypes/html/renderer/layout/geometry/scrollLeftAxis'

const PIXEL_JITTER_PX = 4
const LINE_SCROLL_PX = 40
const WHEEL_SMOOTH_NOTCH_PX = 32
const WHEEL_SMOOTH_TAU_MS = 85
const SETTLE_PX = 0.5
const MAX_FRAME_DT_MS = 48
const EXTERNAL_SCROLL_PX = 1
const EXTENT_CHANGE_PX = 1

export type WheelDeltaInput = {
  ctrlKey?: boolean
  deltaX: number
  deltaY: number
  deltaMode?: number
}

export const shouldMapWheelToHorizontalScroll = (
  geometry: Pick<ILayoutGeometry, 'flipMode' | 'blockAxis'>,
) => geometry.flipMode === 'scroll' && geometry.blockAxis === 'x'

export const resolveHorizontalWheelDelta = (
  event: WheelDeltaInput,
  blockSign: LayoutSign,
): number | undefined => {
  if (event.ctrlKey) {
    return undefined
  }
  const deltaX = event.deltaX
  const deltaY = event.deltaY
  if (
    (event.deltaMode ?? 0) === 0
    && Math.abs(deltaX) < PIXEL_JITTER_PX
    && Math.abs(deltaY) < PIXEL_JITTER_PX
  ) {
    return undefined
  }
  if (Math.abs(deltaX) >= Math.abs(deltaY)) {
    return deltaX === 0 ? undefined : deltaX
  }
  const mapped = deltaY * blockSign
  return mapped === 0 ? undefined : mapped
}

export const normalizeHorizontalWheelDelta = (
  event: WheelDeltaInput,
  mappedDelta: number,
  pageLength: number,
) => {
  const mode = event.deltaMode ?? 0
  if (mode === 1) {
    return mappedDelta * LINE_SCROLL_PX
  }
  if (mode === 2) {
    return mappedDelta * Math.max(1, pageLength)
  }
  return mappedDelta
}

export const shouldSmoothHorizontalWheel = (
  event: WheelDeltaInput,
  normalizedDelta: number,
) => (event.deltaMode ?? 0) !== 0 || Math.abs(normalizedDelta) >= WHEEL_SMOOTH_NOTCH_PX

export const clampScrollLeft = (value: number, max: number) =>
  Math.min(max, Math.max(0, value))

export const getMaxScrollLeft = (element: Pick<HTMLElement, 'scrollWidth' | 'clientWidth'>) =>
  Math.max(0, element.scrollWidth - element.clientWidth)

export const stepSmoothedScroll = (
  current: number,
  target: number,
  dtMs: number,
  tauMs = WHEEL_SMOOTH_TAU_MS,
) => {
  if (current === target || tauMs <= 0) {
    return target
  }
  const dt = Math.min(Math.max(dtMs, 0), MAX_FRAME_DT_MS)
  const next = current + (target - current) * (1 - Math.exp(-dt / tauMs))
  if (Math.abs(target - next) < SETTLE_PX) {
    return target
  }
  return next
}

export class HorizontalWheelAnimator {
  private element: HTMLElement | null = null
  private sign: ScrollLeftSign = 1
  private target = 0
  private frame = 0
  private lastTime = 0
  private lastWritten = Number.NaN
  private lastScrollWidth = Number.NaN

  get isRunning() {
    return this.frame !== 0
  }

  useScrollLeftSign = (sign: ScrollLeftSign) => {
    if (this.sign === sign) {
      return
    }
    this.stop()
    this.sign = sign
  }

  ownsWrittenScroll = (scrollLeft: number) =>
    Number.isFinite(this.lastWritten)
    && Math.abs(scrollLeft - this.lastWritten) <= EXTERNAL_SCROLL_PX

  apply = (element: HTMLElement, delta: number, smooth: boolean) => {
    const max = getMaxScrollLeft(element)
    const logical = toLogicalScrollLeft(element.scrollLeft, this.sign)
    if (!smooth) {
      this.stop()
      element.scrollLeft = fromLogicalScrollLeft(clampScrollLeft(logical + delta, max), this.sign)
      return
    }
    if (this.element !== element || this.frame === 0) {
      this.element = element
      this.target = logical
      this.lastWritten = element.scrollLeft
      this.lastScrollWidth = element.scrollWidth
    }
    this.target = clampScrollLeft(this.target + delta, getMaxScrollLeft(element))
    if (this.frame === 0) {
      this.lastTime = 0
      this.frame = requestAnimationFrame(this.tick)
    }
  }

  stop = () => {
    if (this.frame !== 0) {
      cancelAnimationFrame(this.frame)
      this.frame = 0
    }
    this.lastTime = 0
    this.lastWritten = Number.NaN
    this.lastScrollWidth = Number.NaN
    this.element = null
  }

  dispose = () => {
    this.stop()
  }

  private tick = (now: number) => {
    const element = this.element
    if (!element) {
      this.frame = 0
      return
    }
    if (
      Number.isFinite(this.lastScrollWidth)
      && Math.abs(element.scrollWidth - this.lastScrollWidth) > EXTENT_CHANGE_PX
    ) {
      this.stop()
      return
    }
    if (
      Number.isFinite(this.lastWritten)
      && Math.abs(element.scrollLeft - this.lastWritten) > EXTERNAL_SCROLL_PX
    ) {
      this.stop()
      return
    }
    const dt = this.lastTime === 0 ? 16 : now - this.lastTime
    this.lastTime = now
    const max = getMaxScrollLeft(element)
    this.target = clampScrollLeft(this.target, max)
    const logical = toLogicalScrollLeft(element.scrollLeft, this.sign)
    const nextLogical = stepSmoothedScroll(logical, this.target, dt)
    element.scrollLeft = fromLogicalScrollLeft(nextLogical, this.sign)
    this.lastWritten = element.scrollLeft
    this.lastScrollWidth = element.scrollWidth
    if (nextLogical === this.target) {
      this.frame = 0
      this.element = null
      this.lastWritten = Number.NaN
      this.lastScrollWidth = Number.NaN
      return
    }
    this.frame = requestAnimationFrame(this.tick)
  }
}
