import { afterEach, describe, expect, it, vi } from 'vitest'
import { getLayoutGeometry } from '@foxycape/core/mediaTypes/html/renderer/layout/resolveLayoutRoute'
import {
  clampScrollLeft,
  HorizontalWheelAnimator,
  normalizeHorizontalWheelDelta,
  resolveHorizontalWheelDelta,
  shouldMapWheelToHorizontalScroll,
  shouldSmoothHorizontalWheel,
  stepSmoothedScroll,
} from '@/mediaTypes/html/flip/wheelScroll'

const scrollVerticalRlLtr = getLayoutGeometry({
  flipMode: 'scroll',
  writingMode: 'vertical-rl',
  direction: 'ltr',
})
const scrollVerticalRlRtl = getLayoutGeometry({
  flipMode: 'scroll',
  writingMode: 'vertical-rl',
  direction: 'rtl',
})
const scrollVerticalLrLtr = getLayoutGeometry({
  flipMode: 'scroll',
  writingMode: 'vertical-lr',
  direction: 'ltr',
})
const scrollVerticalLrRtl = getLayoutGeometry({
  flipMode: 'scroll',
  writingMode: 'vertical-lr',
  direction: 'rtl',
})

describe('shouldMapWheelToHorizontalScroll', () => {
  it('maps the four scroll + vertical routes', () => {
    expect(shouldMapWheelToHorizontalScroll(scrollVerticalRlLtr)).toBe(true)
    expect(shouldMapWheelToHorizontalScroll(scrollVerticalRlRtl)).toBe(true)
    expect(shouldMapWheelToHorizontalScroll(scrollVerticalLrLtr)).toBe(true)
    expect(shouldMapWheelToHorizontalScroll(scrollVerticalLrRtl)).toBe(true)
  })

  it('does not map horizontal scroll', () => {
    expect(
      shouldMapWheelToHorizontalScroll(
        getLayoutGeometry({
          flipMode: 'scroll',
          writingMode: 'horizontal-tb',
          direction: 'ltr',
        }),
      ),
    ).toBe(false)
  })

  it('does not map vertical page mode', () => {
    expect(
      shouldMapWheelToHorizontalScroll(
        getLayoutGeometry({
          flipMode: 'page',
          writingMode: 'vertical-rl',
          direction: 'ltr',
        }),
      ),
    ).toBe(false)
  })
})

describe('resolveHorizontalWheelDelta', () => {
  it('maps wheel-down to the reading direction', () => {
    expect(resolveHorizontalWheelDelta({ deltaX: 0, deltaY: 80 }, -1)).toBe(-80)
    expect(resolveHorizontalWheelDelta({ deltaX: 0, deltaY: 80 }, 1)).toBe(80)
  })

  it('keeps trackpad deltaX when it dominates', () => {
    expect(resolveHorizontalWheelDelta({ deltaX: -60, deltaY: 12 }, -1)).toBe(-60)
    expect(resolveHorizontalWheelDelta({ deltaX: 40, deltaY: -8 }, 1)).toBe(40)
  })

  it('skips ctrl+wheel so zoom can handle it', () => {
    expect(
      resolveHorizontalWheelDelta({ ctrlKey: true, deltaX: 0, deltaY: 80 }, 1),
    ).toBeUndefined()
  })

  it('ignores pixel-mode jitter', () => {
    expect(
      resolveHorizontalWheelDelta({ deltaX: 1, deltaY: 2, deltaMode: 0 }, 1),
    ).toBeUndefined()
  })
})

describe('normalizeHorizontalWheelDelta', () => {
  it('keeps pixel deltas as-is', () => {
    expect(
      normalizeHorizontalWheelDelta({ deltaX: 0, deltaY: 100, deltaMode: 0 }, 100, 800),
    ).toBe(100)
  })

  it('converts line and page modes to pixels', () => {
    expect(
      normalizeHorizontalWheelDelta({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 3, 800),
    ).toBe(120)
    expect(
      normalizeHorizontalWheelDelta({ deltaX: 0, deltaY: 1, deltaMode: 2 }, 1, 800),
    ).toBe(800)
  })
})

describe('shouldSmoothHorizontalWheel', () => {
  it('smooths mouse-wheel notches and line mode', () => {
    expect(
      shouldSmoothHorizontalWheel({ deltaX: 0, deltaY: 100, deltaMode: 0 }, 100),
    ).toBe(true)
    expect(
      shouldSmoothHorizontalWheel({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 120),
    ).toBe(true)
  })

  it('applies trackpad pixels immediately', () => {
    expect(
      shouldSmoothHorizontalWheel({ deltaX: 0, deltaY: 12, deltaMode: 0 }, 12),
    ).toBe(false)
  })
})

describe('stepSmoothedScroll', () => {
  it('eases toward the target instead of jumping', () => {
    const next = stepSmoothedScroll(0, 100, 16)
    expect(next).toBeGreaterThan(0)
    expect(next).toBeLessThan(100)
  })

  it('settles on the target after enough time', () => {
    expect(stepSmoothedScroll(99.8, 100, 16)).toBe(100)
    expect(clampScrollLeft(120, 80)).toBe(80)
    expect(clampScrollLeft(-10, 80)).toBe(0)
  })
})

describe('HorizontalWheelAnimator lock', () => {
  let rafQueue: FrameRequestCallback[] = []

  afterEach(() => {
    rafQueue = []
    vi.unstubAllGlobals()
  })

  const stubRaf = () => {
    rafQueue = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb)
      return rafQueue.length
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      rafQueue[id - 1] = () => undefined
    })
  }

  const flushRaf = (now: number) => {
    const callbacks = rafQueue.splice(0)
    for (const cb of callbacks) {
      cb(now)
    }
  }

  const createScroller = () => {
    const state = { scrollLeft: 100, scrollWidth: 2000, clientWidth: 400 }
    return state as HTMLElement & typeof state
  }

  it('stops when scrollLeft is changed externally and does not write back the old target', () => {
    stubRaf()
    const element = createScroller()
    const animator = new HorizontalWheelAnimator()
    animator.apply(element, 240, true)
    flushRaf(16)
    const written = element.scrollLeft
    expect(written).not.toBe(100)
    expect(animator.isRunning).toBe(true)

    element.scrollLeft = written + 80
    flushRaf(32)
    expect(element.scrollLeft).toBe(written + 80)
    expect(animator.isRunning).toBe(false)
  })

  it('stops when scrollWidth changes instead of chasing a clamped target', () => {
    stubRaf()
    const element = createScroller()
    const animator = new HorizontalWheelAnimator()
    animator.apply(element, 240, true)
    flushRaf(16)
    const written = element.scrollLeft
    expect(animator.isRunning).toBe(true)

    element.scrollWidth = 600
    flushRaf(32)
    expect(element.scrollLeft).toBe(written)
    expect(animator.isRunning).toBe(false)
  })

  it('keeps easing when scrollLeft still matches the last write', () => {
    stubRaf()
    const element = createScroller()
    const animator = new HorizontalWheelAnimator()
    animator.apply(element, 240, true)
    flushRaf(16)
    const written = element.scrollLeft
    expect(animator.ownsWrittenScroll(written)).toBe(true)
    expect(animator.ownsWrittenScroll(written + 80)).toBe(false)
    flushRaf(32)
    expect(element.scrollLeft).not.toBe(written)
    expect(animator.isRunning).toBe(true)
    animator.stop()
  })
})

describe('HorizontalWheelAnimator RTL scrollLeft', () => {
  const createScroller = (scrollLeft = 0) => {
    const state = { scrollLeft, scrollWidth: 2000, clientWidth: 400 }
    return state as HTMLElement & typeof state
  }

  it('writes a logical offset as a negative scrollLeft and does not clamp it to 0', () => {
    const element = createScroller()
    const animator = new HorizontalWheelAnimator()
    animator.useScrollLeftSign(-1)
    animator.apply(element, 80, false)
    expect(element.scrollLeft).toBe(-80)
  })
})
