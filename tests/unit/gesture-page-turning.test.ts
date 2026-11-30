import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BrowserCapabilities } from '@foxycape/core/kernal'
import { HtmlSettings } from '@foxycape/core/mediaTypes/html/HtmlSettings'
import { HtmlGesturePageTurning } from '@/mediaTypes/html/flip/HtmlGesturePageTurning'
import { HtmlTouchPageTurning } from '@/mediaTypes/html/flip/HtmlTouchPageTurning'
import { rectsLieEntirelyInFlipZones } from '@/mediaTypes/html/flip/markInFlipZone'
import { getLayoutGeometry } from '@foxycape/core/mediaTypes/html/renderer/layout/resolveLayoutRoute'
import {
  canFlipPastNestedScroll,
  markClickFlipSuppressed,
  readFollowStartTranslate,
  readSignedStyleTranslate,
  resetClickFlipSuppress,
  resolveFollowDelta,
  resolveFollowStartCss,
  resolveGestureAxisLock,
  resolveSwipePageDirection,
  shouldCommitGestureFlip,
  shouldSuppressClickFlip,
  toFollowTranslateCss,
} from '@/mediaTypes/html/flip/gesturePageTurning'

describe('resolveGestureAxisLock', () => {
  it('stays undecided below the lock threshold', () => {
    expect(resolveGestureAxisLock(8, 4, 'x')).toBe('undecided')
    expect(resolveGestureAxisLock(4, 8, 'y')).toBe('undecided')
  })

  it('locks to the page axis when that axis dominates', () => {
    expect(resolveGestureAxisLock(20, 8, 'x')).toBe('page')
    expect(resolveGestureAxisLock(8, 20, 'y')).toBe('page')
  })

  it('rejects orthogonal-dominant swipes for horizontal pages', () => {
    expect(resolveGestureAxisLock(8, 20, 'x')).toBe('orthogonal')
    expect(resolveGestureAxisLock(12, 12, 'x')).toBe('orthogonal')
  })

  it('rejects orthogonal-dominant swipes for vertical pages', () => {
    expect(resolveGestureAxisLock(20, 8, 'y')).toBe('orthogonal')
    expect(resolveGestureAxisLock(16, 16, 'y')).toBe('page')
  })
})

describe('resolveSwipePageDirection', () => {
  it('maps LTR horizontal swipe left to next', () => {
    expect(resolveSwipePageDirection(-80, 1)).toBe('next')
    expect(resolveSwipePageDirection(80, 1)).toBe('previous')
  })

  it('maps RTL horizontal swipe right to next', () => {
    expect(resolveSwipePageDirection(80, -1)).toBe('next')
    expect(resolveSwipePageDirection(-80, -1)).toBe('previous')
  })

  it('maps vertical swipe up to next', () => {
    expect(resolveSwipePageDirection(-80, 1)).toBe('next')
    expect(resolveSwipePageDirection(80, 1)).toBe('previous')
  })

  it('returns undefined when there is no movement', () => {
    expect(resolveSwipePageDirection(0, 1)).toBeUndefined()
    expect(resolveSwipePageDirection(0, -1)).toBeUndefined()
  })
})

describe('shouldCommitGestureFlip', () => {
  it('commits a flick that is fast enough and long enough', () => {
    expect(
      shouldCommitGestureFlip({
        distance: 40,
        durationMs: 80,
        viewportLength: 400,
      }),
    ).toBe(true)
  })

  it('commits a slow drag past a quarter of the viewport', () => {
    expect(
      shouldCommitGestureFlip({
        distance: 120,
        durationMs: 800,
        viewportLength: 400,
      }),
    ).toBe(true)
  })

  it('snaps back when the swipe is short and slow', () => {
    expect(
      shouldCommitGestureFlip({
        distance: 20,
        durationMs: 200,
        viewportLength: 400,
      }),
    ).toBe(false)
  })

  it('does not treat a short slow drag as a flick even when it is 40px', () => {
    expect(
      shouldCommitGestureFlip({
        distance: 40,
        durationMs: 400,
        viewportLength: 400,
      }),
    ).toBe(false)
  })
})

describe('canFlipPastNestedScroll', () => {
  it('allows a previous-direction flip only at the start edge', () => {
    expect(
      canFlipPastNestedScroll({
        delta: 40,
        scrollOffset: 0,
        scrollSize: 400,
        clientSize: 200,
      }),
    ).toBe(true)
    expect(
      canFlipPastNestedScroll({
        delta: 40,
        scrollOffset: 20,
        scrollSize: 400,
        clientSize: 200,
      }),
    ).toBe(false)
  })

  it('allows a next-direction flip only at the end edge', () => {
    expect(
      canFlipPastNestedScroll({
        delta: -40,
        scrollOffset: 200,
        scrollSize: 400,
        clientSize: 200,
      }),
    ).toBe(true)
    expect(
      canFlipPastNestedScroll({
        delta: -40,
        scrollOffset: 0,
        scrollSize: 400,
        clientSize: 200,
      }),
    ).toBe(false)
  })

  it('treats a negative RTL scrollLeft end as the end edge', () => {
    expect(
      canFlipPastNestedScroll({
        delta: -40,
        scrollOffset: -200,
        scrollSize: 400,
        clientSize: 200,
      }),
    ).toBe(true)
  })
})

describe('resolveFollowDelta', () => {
  it('uses the raw screen delta for host (non-iframe) events', () => {
    expect(resolveFollowDelta(48, false, -200, -240)).toBe(48)
  })

  it('adds the painted follow offset when iframe coordinates stall', () => {
    expect(resolveFollowDelta(12, true, -240, -240)).toBe(12)
    expect(resolveFollowDelta(0, true, -200, -240)).toBe(40)
    expect(resolveFollowDelta(8, true, -200, -240)).toBe(48)
  })
})

describe('toFollowTranslateCss / readSignedStyleTranslate', () => {
  it('writes a signed translate on the page axis', () => {
    expect(toFollowTranslateCss(-120, 'x')).toBe('translate3d(-120px,0,0)')
    expect(toFollowTranslateCss(120, 'x')).toBe('translate3d(120px,0,0)')
    expect(toFollowTranslateCss(80, 'y')).toBe('translate3d(0,80px,0)')
  })

  it('reads the signed style translate without computed style', () => {
    const element = document.createElement('div')
    element.style.transform = 'translate3d(-240px,0,0)'
    expect(readSignedStyleTranslate(element, 'x')).toBe(-240)
    element.style.transform = 'translate3d(120px,0,0)'
    expect(readSignedStyleTranslate(element, 'x')).toBe(120)
    element.style.transform = 'translate3d(0,-180px,0)'
    expect(readSignedStyleTranslate(element, 'y')).toBe(-180)
  })
})

describe('readFollowStartTranslate / resolveFollowStartCss', () => {
  const rtl = getLayoutGeometry({
    flipMode: 'page',
    writingMode: 'horizontal-tb',
    direction: 'rtl',
  })
  const ltr = getLayoutGeometry({
    flipMode: 'page',
    writingMode: 'horizontal-tb',
    direction: 'ltr',
  })

  it('uses unsigned data-target-transform as the RTL signed start', () => {
    const element = document.createElement('div')
    element.setAttribute('data-target-transform', '120')
    element.style.transform = 'translate3d(0px,0,0)'
    expect(readFollowStartTranslate(element, rtl)).toBe(120)
    expect(resolveFollowStartCss('120', 0, rtl)).toBe('translate3d(120px,0,0)')
  })

  it('uses unsigned data-target-transform as the LTR signed start', () => {
    const element = document.createElement('div')
    element.setAttribute('data-target-transform', '120')
    element.style.transform = 'translate3d(0px,0,0)'
    expect(readFollowStartTranslate(element, ltr)).toBe(-120)
    expect(resolveFollowStartCss('120', 0, ltr)).toBe('translate3d(-120px,0,0)')
  })

  it('falls back to the painted style when data-target-transform is missing', () => {
    const element = document.createElement('div')
    element.style.transform = 'translate3d(80px,0,0)'
    expect(readFollowStartTranslate(element, rtl)).toBe(80)
    expect(resolveFollowStartCss(null, 80, rtl)).toBe('translate3d(80px,0,0)')
  })
})

describe('shouldSuppressClickFlip', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    resetClickFlipSuppress()
  })

  it('suppresses click flips for a short window', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000)
    markClickFlipSuppressed(400)
    expect(shouldSuppressClickFlip()).toBe(true)
    vi.setSystemTime(1_500)
    expect(shouldSuppressClickFlip()).toBe(false)
  })

  it('blocks edge-tap page turning while the swipe suppress window is active', () => {
    vi.spyOn(BrowserCapabilities, 'isSupportTouch').mockReturnValue(true)
    const container = document.createElement('div')
    container.classList.add('layout-page-horizontal-tb-ltr')
    Object.defineProperty(container, 'clientWidth', { value: 400 })
    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 400,
      bottom: 600,
      width: 400,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
    const turning = new HtmlTouchPageTurning({
      getRendererContainer: () => container,
      htmlOptions: { writingMode: 'horizontal-tb', direction: 'ltr', flipMode: 'page' },
    } as never)
    const event = { clientX: 20, target: container, view: window } as unknown as PointerEvent
    expect(turning.getFlipDistance(event).canFlipPage).toBe(true)
    markClickFlipSuppressed(400)
    expect(turning.getFlipDistance(event).canFlipPage).toBe(false)
  })
})

describe('HtmlGesturePageTurning rtl start', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0)
      return 1
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const createTouch = (type: string, x: number, target: EventTarget) => {
    const touch = { identifier: 1, clientX: x, clientY: 40, target }
    return {
      type,
      target,
      cancelable: true,
      preventDefault: vi.fn(),
      stopImmediatePropagation: vi.fn(),
      targetTouches: type === 'touchend' ? [] : [touch],
      changedTouches: [touch],
      view: window,
    } as unknown as TouchEvent
  }

  it('locks the official RTL signed transform before the first follow write', () => {
    vi.spyOn(BrowserCapabilities, 'isSupportTouch').mockReturnValue(true)
    const transform = document.createElement('div')
    transform.className = HtmlSettings.TransformContainerCssName
    transform.setAttribute('data-target-transform', '120')
    transform.style.transform = 'translate3d(0px,0,0)'
    const shadow = document.createElement('div')
    shadow.className = HtmlSettings.ContentsShadowContainerCssName
    shadow.appendChild(transform)
    const container = document.createElement('div')
    container.appendChild(shadow)
    Object.defineProperty(container, 'clientWidth', { value: 400 })
    const events = {
      on: vi.fn(),
      off: vi.fn(),
    }
    const gesture = new HtmlGesturePageTurning({
      getRendererContainer: () => container,
      htmlOptions: { writingMode: 'horizontal-tb', direction: 'rtl', flipMode: 'page' },
      owner: { events },
    } as never)
    gesture.initialize()
    const handlers = gesture as never as {
      onTouchStart: (event: TouchEvent) => void
      onTouchMove: (event: TouchEvent) => void
    }
    handlers.onTouchStart(createTouch('touchstart', 200, shadow))
    expect(transform.style.transform).toBe('translate3d(120px,0,0)')
    expect(transform.getAttribute(HtmlSettings.PageMovingAttributeName)).toBe('true')
    handlers.onTouchMove(createTouch('touchmove', 160, shadow))
    expect(transform.style.transform).toBe('translate3d(80px,0,0)')
  })

  it('locks the official LTR signed transform before the first follow write', () => {
    vi.spyOn(BrowserCapabilities, 'isSupportTouch').mockReturnValue(true)
    const transform = document.createElement('div')
    transform.className = HtmlSettings.TransformContainerCssName
    transform.setAttribute('data-target-transform', '120')
    transform.style.transform = 'translate3d(0px,0,0)'
    const shadow = document.createElement('div')
    shadow.className = HtmlSettings.ContentsShadowContainerCssName
    shadow.appendChild(transform)
    const container = document.createElement('div')
    container.appendChild(shadow)
    Object.defineProperty(container, 'clientWidth', { value: 400 })
    const gesture = new HtmlGesturePageTurning({
      getRendererContainer: () => container,
      htmlOptions: { writingMode: 'horizontal-tb', direction: 'ltr', flipMode: 'page' },
      owner: { events: { on: vi.fn(), off: vi.fn() } },
    } as never)
    gesture.initialize()
    const handlers = gesture as never as {
      onTouchStart: (event: TouchEvent) => void
      onTouchMove: (event: TouchEvent) => void
    }
    handlers.onTouchStart(createTouch('touchstart', 200, shadow))
    expect(transform.style.transform).toBe('translate3d(-120px,0,0)')
    handlers.onTouchMove(createTouch('touchmove', 160, shadow))
    expect(transform.style.transform).toBe('translate3d(-160px,0,0)')
    expect(transform.style.transition).toBe('none')
  })

  it('coalesces follow writes to one transform per frame', () => {
    const callbacks: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callbacks.push(callback)
      return callbacks.length
    })
    vi.spyOn(BrowserCapabilities, 'isSupportTouch').mockReturnValue(true)
    const transform = document.createElement('div')
    transform.className = HtmlSettings.TransformContainerCssName
    transform.setAttribute('data-target-transform', '0')
    transform.style.transform = 'translate3d(0px,0,0)'
    const shadow = document.createElement('div')
    shadow.className = HtmlSettings.ContentsShadowContainerCssName
    shadow.appendChild(transform)
    const container = document.createElement('div')
    container.appendChild(shadow)
    const gesture = new HtmlGesturePageTurning({
      getRendererContainer: () => container,
      htmlOptions: { writingMode: 'horizontal-tb', direction: 'ltr', flipMode: 'page' },
      owner: { events: { on: vi.fn(), off: vi.fn() } },
    } as never)
    gesture.initialize()
    const handlers = gesture as never as {
      onTouchStart: (event: TouchEvent) => void
      onTouchMove: (event: TouchEvent) => void
    }
    handlers.onTouchStart(createTouch('touchstart', 200, shadow))
    const startCss = transform.style.transform
    handlers.onTouchMove(createTouch('touchmove', 180, shadow))
    handlers.onTouchMove(createTouch('touchmove', 140, shadow))
    expect(callbacks).toHaveLength(1)
    expect(transform.style.transform).toBe(startCss)
    callbacks[0]?.(0)
    expect(transform.style.transform).toBe('translate3d(-60px,0,0)')
  })

  const mockTextSelection = () => {
    vi.spyOn(document, 'getSelection').mockReturnValue({
      isCollapsed: false,
      getRangeAt: () => ({
        collapsed: false,
        toString: () => 'selected text',
      }),
    } as unknown as Selection)
  }

  it('does not follow the finger when a text selection already exists', () => {
    vi.spyOn(BrowserCapabilities, 'isSupportTouch').mockReturnValue(true)
    mockTextSelection()
    const transform = document.createElement('div')
    transform.className = HtmlSettings.TransformContainerCssName
    transform.setAttribute('data-target-transform', '0')
    transform.style.transform = 'translate3d(0px,0,0)'
    const shadow = document.createElement('div')
    shadow.className = HtmlSettings.ContentsShadowContainerCssName
    shadow.appendChild(transform)
    const container = document.createElement('div')
    container.appendChild(shadow)
    const gesture = new HtmlGesturePageTurning({
      getRendererContainer: () => container,
      htmlOptions: { writingMode: 'horizontal-tb', direction: 'ltr', flipMode: 'page' },
      owner: { events: { on: vi.fn(), off: vi.fn() } },
    } as never)
    gesture.initialize()
    const handlers = gesture as never as {
      onTouchStart: (event: TouchEvent) => void
      onTouchMove: (event: TouchEvent) => void
    }
    const move = createTouch('touchmove', 80, shadow)
    handlers.onTouchStart(createTouch('touchstart', 200, shadow))
    handlers.onTouchMove(move)
    expect(transform.style.transform).toBe('translate3d(0px,0,0)')
    expect(move.preventDefault).not.toHaveBeenCalled()
  })

  it('snaps back and stops following once a selection appears mid-drag', () => {
    vi.spyOn(BrowserCapabilities, 'isSupportTouch').mockReturnValue(true)
    const transform = document.createElement('div')
    transform.className = HtmlSettings.TransformContainerCssName
    transform.setAttribute('data-target-transform', '0')
    transform.style.transform = 'translate3d(0px,0,0)'
    const shadow = document.createElement('div')
    shadow.className = HtmlSettings.ContentsShadowContainerCssName
    shadow.appendChild(transform)
    const container = document.createElement('div')
    container.appendChild(shadow)
    const gesture = new HtmlGesturePageTurning({
      getRendererContainer: () => container,
      htmlOptions: { writingMode: 'horizontal-tb', direction: 'ltr', flipMode: 'page' },
      owner: { events: { on: vi.fn(), off: vi.fn() } },
    } as never)
    gesture.initialize()
    const handlers = gesture as never as {
      onTouchStart: (event: TouchEvent) => void
      onTouchMove: (event: TouchEvent) => void
      onTouchEnd: (event: TouchEvent) => Promise<void>
    }
    handlers.onTouchStart(createTouch('touchstart', 200, shadow))
    handlers.onTouchMove(createTouch('touchmove', 80, shadow))
    expect(transform.style.transform).toBe('translate3d(-120px,0,0)')
    mockTextSelection()
    const selectingMove = createTouch('touchmove', 40, shadow)
    handlers.onTouchMove(selectingMove)
    expect(transform.style.transform).toBe('translate3d(0px,0,0)')
    expect(selectingMove.preventDefault).not.toHaveBeenCalled()
    const end = createTouch('touchend', 40, shadow)
    void handlers.onTouchEnd(end)
    expect(end.stopImmediatePropagation).not.toHaveBeenCalled()
  })
})

describe('rectsLieEntirelyInFlipZones', () => {
  const width = 400
  const distance = 100

  it('accepts a span that sits entirely in the right zone', () => {
    expect(rectsLieEntirelyInFlipZones([{ left: 320, right: 380 }], width, distance)).toBe(true)
  })

  it('accepts a span that sits entirely in the left zone', () => {
    expect(rectsLieEntirelyInFlipZones([{ left: 12, right: 48 }], width, distance)).toBe(true)
  })

  it('accepts a wrapped mark whose spans sit on opposite edges', () => {
    expect(
      rectsLieEntirelyInFlipZones(
        [
          { left: 340, right: 392 },
          { left: 8, right: 36 },
        ],
        width,
        distance,
      ),
    ).toBe(true)
  })

  it('rejects a span that reaches into the middle', () => {
    expect(rectsLieEntirelyInFlipZones([{ left: 80, right: 140 }], width, distance)).toBe(false)
  })

  it('ignores empty spans', () => {
    expect(
      rectsLieEntirelyInFlipZones(
        [
          { left: 20, right: 20 },
          { left: 330, right: 370 },
        ],
        width,
        distance,
      ),
    ).toBe(true)
    expect(rectsLieEntirelyInFlipZones([{ left: 20, right: 20 }], width, distance)).toBe(false)
  })
})
