import { BrowserCapabilities } from '@foxycape/core/kernal'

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
