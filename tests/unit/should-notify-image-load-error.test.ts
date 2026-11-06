import { describe, expect, it } from 'vitest'
import { shouldNotifyImageLoadError } from '@/image/viewer/shouldNotifyImageLoadError'

describe('shouldNotifyImageLoadError', () => {
  it('only toasts the current slide after the viewer is open', () => {
    expect(shouldNotifyImageLoadError(2, 2, 0)).toBe(true)
    expect(shouldNotifyImageLoadError(1, 2, 0)).toBe(false)
    expect(shouldNotifyImageLoadError(3, 2, 0)).toBe(false)
  })

  it('toasts the opening image before PhotoSwipe reports a current index', () => {
    expect(shouldNotifyImageLoadError(0, undefined, 0)).toBe(true)
    expect(shouldNotifyImageLoadError(1, undefined, 0)).toBe(false)
    expect(shouldNotifyImageLoadError(2, undefined, 2)).toBe(true)
  })

  it('does not toast neighbors while opening', () => {
    expect(shouldNotifyImageLoadError(3, undefined, 0)).toBe(false)
    expect(shouldNotifyImageLoadError(5, -1, 1)).toBe(false)
  })
})
