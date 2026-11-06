import { describe, expect, it } from 'vitest'
import {
  beginOverlayPointerLock,
  endOverlayPointerLock,
  isOverlayPointerLocked,
  subscribeOverlayPointerLock,
} from '@/components/ui/panel-resizer/overlayPointerLock'

describe('overlay pointer lock', () => {
  it('notifies subscribers when the first lock starts and the last lock ends', () => {
    const seen: boolean[] = []
    const stop = subscribeOverlayPointerLock((isLocked) => {
      seen.push(isLocked)
    })
    beginOverlayPointerLock()
    beginOverlayPointerLock()
    expect(isOverlayPointerLocked()).toBe(true)
    expect(seen).toEqual([true])
    endOverlayPointerLock()
    expect(seen).toEqual([true])
    endOverlayPointerLock()
    expect(isOverlayPointerLocked()).toBe(false)
    expect(seen).toEqual([true, false])
    expect(document.documentElement.classList.contains('is-resizing')).toBe(false)
    stop()
  })
})
