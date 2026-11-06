import { BrowserCapabilities } from '@foxycape/core/kernal'

export type LayoutSize = 'compact' | 'medium' | 'expanded'
export type PointerClass = 'coarse' | 'fine' | 'hybrid'

export const COMPACT_LAYOUT_PX = 768
export const EXPANDED_LAYOUT_PX = 1024
/** Stay in touch chrome until width clears the 48px workspace sidebar. */
export const TOUCH_CHROME_EXIT_PX = 1080

const matchesMedia = (query: string) =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia(query).matches

/**
 * True when the device actually has a touch / coarse pointer.
 * Do not use `ontouchstart in window` — Chrome desktop reports that even without a touchscreen.
 */
export const isTouchUi = (): boolean => {
  if (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) {
    return true
  }
  return BrowserCapabilities.hasCoarsePointer()
}

export const resolvePointerClass = (): PointerClass => {
  const hasFine = matchesMedia('(any-pointer: fine)')
  const hasCoarse =
    matchesMedia('(any-pointer: coarse)') ||
    (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)
  if (hasFine && hasCoarse) {
    return 'hybrid'
  }
  if (hasCoarse) {
    return 'coarse'
  }
  return 'fine'
}

export const resolveLayoutSize = (width: number): LayoutSize => {
  if (width > 0 && width < COMPACT_LAYOUT_PX) {
    return 'compact'
  }
  if (width >= EXPANDED_LAYOUT_PX) {
    return 'expanded'
  }
  return 'medium'
}

export const resolveIsCompactChrome = (width: number, pointerClass = resolvePointerClass()) =>
  pointerClass !== 'fine' && width > 0 && resolveLayoutSize(width) !== 'expanded'

export const resolveIsTouchChrome = (
  width: number,
  pointerClass = resolvePointerClass(),
  wasTouchChrome = false,
) => {
  if (pointerClass === 'fine' || width <= 0) {
    return false
  }
  if (wasTouchChrome) {
    return width < TOUCH_CHROME_EXIT_PX
  }
  return width < EXPANDED_LAYOUT_PX
}
