import { BrowserCapabilities, EventNames, type IDocument } from '@foxycape/core/kernal'
import { getDocumentBody } from '@foxycape/core/kernal/html/finder'
import { checkHasValidRange } from '@foxycape/core/kernal/html/selection'
import { HtmlSettings } from '@foxycape/core/mediaTypes/html/HtmlSettings'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import { getLayoutGeometry } from '@foxycape/core/mediaTypes/html/renderer/layout/resolveLayoutRoute'
import type {
  ILayoutGeometry,
  LayoutAxis,
  LayoutSign,
} from '@foxycape/core/mediaTypes/html/renderer/layout/geometry/ILayoutGeometry'
import {
  canFlipPastNestedScroll,
  isIframeTouchEvent,
  markClickFlipSuppressed,
  readFollowStartTranslate,
  readSignedStyleTranslate,
  readTouchClientPoint,
  resolveFollowDelta,
  resolveFollowStartCss,
  resolveGestureAxisLock,
  resolveSwipePageDirection,
  shouldCommitGestureFlip,
  toFollowTranslateCss,
  type GestureAxisLock,
} from './gesturePageTurning'

const NESTED_SCROLL_OVERFLOW_SLOP_PX = 10

export class HtmlGesturePageTurning {
  private transformContainer: HTMLElement | null = null
  private contentsShadowContainer: HTMLElement | null = null
  private isPointerDown = false
  private didFollow = false
  private gestureLock: GestureAxisLock = 'undecided'
  private pageAxis: LayoutAxis = 'x'
  private pageSign: LayoutSign = 1
  private touchStartX = 0
  private touchStartY = 0
  private touchStartTime = 0
  private startTranslate = 0
  private lastTranslate = 0
  private contentScrollElement: Element | null = null
  private touchStartScrollOffset = 0
  private nestedScrollSize = 0
  private nestedClientSize = 0
  private pageGestureActive = false
  private followFrame = 0
  private followCss = ''
  private clearMovingTimer = 0
  private readonly shadowListenerOptions: AddEventListenerOptions = { passive: false }

  constructor(private readonly renderer: IHtmlRenderer) {}

  initialize = () => {
    if (!BrowserCapabilities.isSupportTouch()) {
      return
    }
    const container = this.renderer.getRendererContainer()
    this.transformContainer = container.querySelector(
      `.${HtmlSettings.TransformContainerCssName}`,
    )
    this.contentsShadowContainer = container.querySelector(
      `.${HtmlSettings.ContentsShadowContainerCssName}`,
    )
    this.bindEvents()
  }

  dispose = async () => {
    this.unbindEvents()
    this.cancelFollowPaint()
    this.clearPageMoving()
    this.resetGesture()
  }

  private bindEvents = () => {
    const events = this.renderer.owner.events
    events.on(EventNames.DocumentTouchStart, this.onTouchStart)
    events.on(EventNames.DocumentTouchMove, this.onTouchMove)
    events.on(EventNames.DocumentTouchEnd, this.onTouchEnd)
    events.on(EventNames.DocumentTouchCancel, this.onTouchCancel)
    this.contentsShadowContainer?.addEventListener(
      'touchstart',
      this.onTouchStart,
      this.shadowListenerOptions,
    )
    this.contentsShadowContainer?.addEventListener(
      'touchmove',
      this.onTouchMove,
      this.shadowListenerOptions,
    )
    this.contentsShadowContainer?.addEventListener(
      'touchend',
      this.onTouchEnd,
      this.shadowListenerOptions,
    )
    this.contentsShadowContainer?.addEventListener(
      'touchcancel',
      this.onTouchCancel,
      this.shadowListenerOptions,
    )
  }

  private unbindEvents = () => {
    const events = this.renderer.owner.events
    events.off(EventNames.DocumentTouchStart, this.onTouchStart)
    events.off(EventNames.DocumentTouchMove, this.onTouchMove)
    events.off(EventNames.DocumentTouchEnd, this.onTouchEnd)
    events.off(EventNames.DocumentTouchCancel, this.onTouchCancel)
    this.contentsShadowContainer?.removeEventListener(
      'touchstart',
      this.onTouchStart,
      this.shadowListenerOptions,
    )
    this.contentsShadowContainer?.removeEventListener(
      'touchmove',
      this.onTouchMove,
      this.shadowListenerOptions,
    )
    this.contentsShadowContainer?.removeEventListener(
      'touchend',
      this.onTouchEnd,
      this.shadowListenerOptions,
    )
    this.contentsShadowContainer?.removeEventListener(
      'touchcancel',
      this.onTouchCancel,
      this.shadowListenerOptions,
    )
  }

  private isPageMode = () =>
    getLayoutGeometry(this.renderer.htmlOptions).flipMode == 'page'

  private hasTextSelection = (event: Event) => {
    const target = event.target as { nodeType?: unknown; ownerDocument?: Document | null } | null
    if (!target || typeof target.nodeType !== 'number') return false
    return !!target.ownerDocument && checkHasValidRange(target.ownerDocument)
  }

  private cancelPageGesture = () => {
    const wasFollowing = this.didFollow
    const startTranslate = this.startTranslate
    const pageAxis = this.pageAxis
    this.isPointerDown = false
    this.didFollow = false
    this.gestureLock = 'undecided'
    this.contentScrollElement = null
    this.pageGestureActive = false
    this.cancelFollowPaint()
    if (wasFollowing && this.transformContainer) {
      this.snapTo(startTranslate, pageAxis)
      return
    }
    this.clearPageMovingSoon()
  }

  private onTouchStart = (event: TouchEvent, _doc?: IDocument) => {
    if (!this.isPageMode() || !this.transformContainer || this.hasTextSelection(event)) {
      this.pageGestureActive = false
      return
    }
    const geometry = getLayoutGeometry(this.renderer.htmlOptions)
    if (geometry.flipMode !== 'page') {
      this.pageGestureActive = false
      return
    }
    this.clearMovingTimerIfNeeded()
    this.cancelFollowPaint()
    this.pageAxis = geometry.pageAxis
    this.pageSign = geometry.pageSign
    this.pageGestureActive = true
    this.isPointerDown = true
    this.didFollow = false
    this.gestureLock = 'undecided'
    const point = readTouchClientPoint(event)
    this.touchStartX = point.x
    this.touchStartY = point.y
    this.touchStartTime = Date.now()
    this.startTranslate = readFollowStartTranslate(this.transformContainer, geometry)
    this.lastTranslate = this.startTranslate
    this.lockFollowStart(geometry)
    this.contentScrollElement = this.findScrollElement(event.target as Element | null)
    this.touchStartScrollOffset = this.readScrollOffset(this.contentScrollElement)
    this.nestedScrollSize = this.contentScrollElement
      ? (this.pageAxis === 'y' ? this.contentScrollElement.scrollHeight : this.contentScrollElement.scrollWidth)
      : 0
    this.nestedClientSize = this.contentScrollElement
      ? (this.pageAxis === 'y' ? this.contentScrollElement.clientHeight : this.contentScrollElement.clientWidth)
      : 0
  }

  private onTouchMove = (event: TouchEvent) => {
    if (!this.isPointerDown || !this.pageGestureActive || !this.transformContainer) {
      return
    }
    if (this.hasTextSelection(event)) {
      this.cancelPageGesture()
      return
    }
    const point = readTouchClientPoint(event)
    const deltaX = point.x - this.touchStartX
    const deltaY = point.y - this.touchStartY
    if (this.gestureLock === 'orthogonal') {
      return
    }
    if (this.gestureLock === 'undecided') {
      this.gestureLock = resolveGestureAxisLock(deltaX, deltaY, this.pageAxis)
      if (this.gestureLock !== 'page') {
        return
      }
    }
    const rawDelta = this.pageAxis === 'y' ? deltaY : deltaX
    if (this.contentScrollElement && !this.canFlipNestedScroll(rawDelta)) {
      return
    }
    if (event.cancelable) {
      event.preventDefault()
    }
    const isIframe = isIframeTouchEvent(event)
    const painted = isIframe
      ? readSignedStyleTranslate(this.transformContainer, this.pageAxis)
      : this.lastTranslate
    const delta = resolveFollowDelta(rawDelta, isIframe, painted, this.startTranslate)
    this.lastTranslate = this.startTranslate + delta
    this.didFollow = true
    this.scheduleFollowPaint()
  }

  private onTouchEnd = async (event: TouchEvent) => {
    if (this.pageGestureActive && this.hasTextSelection(event)) {
      this.flushFollowPaint()
      this.cancelPageGesture()
      return
    }
    this.flushFollowPaint()
    const wasFollowing = this.didFollow
    const startTranslate = this.startTranslate
    const lastTranslate = this.lastTranslate
    const durationMs = Date.now() - this.touchStartTime
    const pageAxis = this.pageAxis
    const pageSign = this.pageSign
    const pageGestureActive = this.pageGestureActive
    this.isPointerDown = false
    this.didFollow = false
    this.gestureLock = 'undecided'
    this.contentScrollElement = null
    this.pageGestureActive = false
    if (!wasFollowing || !pageGestureActive || !this.transformContainer) {
      this.clearPageMovingSoon()
      return
    }
    const delta = lastTranslate - startTranslate
    const viewport = this.renderer.getRendererContainer()
    const viewportLength = pageAxis === 'y' ? viewport.clientHeight : viewport.clientWidth
    if (
      shouldCommitGestureFlip({
        distance: delta,
        durationMs,
        viewportLength,
      })
    ) {
      event.stopImmediatePropagation()
      markClickFlipSuppressed()
      this.prepareSettleTransition()
      const direction = resolveSwipePageDirection(delta, pageSign)
      const navigator = this.renderer.pagingNavigator
      let success = false
      if (direction === 'previous') {
        success = !!(await navigator?.gotoPreviousPage({
          trigger: 'user',
          triggerType: 'touch',
        }))
      } else if (direction === 'next') {
        success = !!(await navigator?.gotoNextPage({
          trigger: 'user',
          triggerType: 'touch',
        }))
      }
      if (!success) {
        this.snapTo(startTranslate, pageAxis)
      }
      this.clearPageMovingSoon()
      return
    }
    if (delta !== 0) {
      this.snapTo(startTranslate, pageAxis)
      this.clearPageMovingSoon()
      return
    }
    this.clearPageMovingSoon()
  }

  private onTouchCancel = () => {
    this.flushFollowPaint()
    const wasFollowing = this.didFollow
    const startTranslate = this.startTranslate
    const pageAxis = this.pageAxis
    this.isPointerDown = false
    this.didFollow = false
    this.gestureLock = 'undecided'
    this.contentScrollElement = null
    this.pageGestureActive = false
    if (wasFollowing && this.transformContainer) {
      this.snapTo(startTranslate, pageAxis)
      return
    }
    this.clearPageMovingSoon()
  }

  private scheduleFollowPaint = () => {
    if (this.followFrame) {
      return
    }
    this.followFrame = requestAnimationFrame(this.paintFollow)
  }

  private paintFollow = () => {
    this.followFrame = 0
    if (!this.transformContainer) {
      return
    }
    const next = toFollowTranslateCss(this.lastTranslate, this.pageAxis)
    if (this.followCss === next || this.transformContainer.style.transform === next) {
      this.followCss = next
      return
    }
    this.followCss = next
    this.transformContainer.style.transform = next
  }

  private flushFollowPaint = () => {
    if (!this.followFrame) {
      return
    }
    cancelAnimationFrame(this.followFrame)
    this.followFrame = 0
    this.paintFollow()
  }

  private cancelFollowPaint = () => {
    if (!this.followFrame) {
      return
    }
    cancelAnimationFrame(this.followFrame)
    this.followFrame = 0
  }

  private snapTo = (signed: number, _axis: LayoutAxis) => {
    if (!this.transformContainer) {
      return
    }
    this.prepareSettleTransition()
    this.transformContainer.style.transform = resolveFollowStartCss(
      this.transformContainer.getAttribute('data-target-transform'),
      signed,
      getLayoutGeometry(this.renderer.htmlOptions),
    )
  }

  private prepareSettleTransition = () => {
    if (!this.transformContainer) {
      return
    }
    this.transformContainer.style.transition = 'transform 0.2s ease'
    this.transformContainer.addEventListener('transitionend', this.onTransitionEnd, {
      once: true,
    })
  }

  private onTransitionEnd = (event: TransitionEvent) => {
    const element = event.target as HTMLElement
    if (element !== this.transformContainer) {
      return
    }
    element.style.removeProperty('transition')
    element.style.removeProperty('will-change')
    this.clearPageMoving()
  }

  private lockFollowStart = (geometry: ILayoutGeometry) => {
    if (!this.transformContainer) {
      return
    }
    this.transformContainer.style.transition = 'none'
    const nextTransform = resolveFollowStartCss(
      this.transformContainer.getAttribute('data-target-transform'),
      this.startTranslate,
      geometry,
    )
    this.followCss = nextTransform
    if (this.transformContainer.style.transform !== nextTransform) {
      this.transformContainer.style.transform = nextTransform
    }
    this.markPageMoving()
  }

  private markPageMoving = () => {
    if (!this.transformContainer) {
      return
    }
    if (this.transformContainer.hasAttribute(HtmlSettings.PageMovingAttributeName)) {
      return
    }
    this.transformContainer.setAttribute(HtmlSettings.PageMovingAttributeName, 'true')
  }

  private clearPageMoving = () => {
    this.clearMovingTimerIfNeeded()
    this.transformContainer?.removeAttribute(HtmlSettings.PageMovingAttributeName)
    this.transformContainer?.style.removeProperty('will-change')
  }

  private clearPageMovingSoon = () => {
    this.clearMovingTimerIfNeeded()
    this.clearMovingTimer = window.setTimeout(() => {
      this.clearMovingTimer = 0
      this.clearPageMoving()
    }, 300)
  }

  private clearMovingTimerIfNeeded = () => {
    if (!this.clearMovingTimer) {
      return
    }
    window.clearTimeout(this.clearMovingTimer)
    this.clearMovingTimer = 0
  }

  private resetGesture = () => {
    this.isPointerDown = false
    this.didFollow = false
    this.gestureLock = 'undecided'
    this.contentScrollElement = null
    this.pageGestureActive = false
    this.followCss = ''
  }

  private canFlipNestedScroll = (delta: number) => {
    if (!this.contentScrollElement) {
      return true
    }
    return canFlipPastNestedScroll({
      delta,
      scrollOffset: this.touchStartScrollOffset,
      scrollSize: this.nestedScrollSize,
      clientSize: this.nestedClientSize,
    })
  }

  private readScrollOffset = (element: Element | null) => {
    if (!element) {
      return 0
    }
    return this.pageAxis === 'y'
      ? (element as HTMLElement).scrollTop
      : (element as HTMLElement).scrollLeft
  }

  private findScrollElement = (element: Element | null) => {
    if (!element) {
      return null
    }
    const body = getDocumentBody(element.ownerDocument)
    const viewport = this.renderer.getRendererContainer()
    const extentAttr = this.pageAxis === 'y' ? 'data-page-height' : 'data-column-width'
    const parsedExtent = Number.parseFloat(viewport.getAttribute(extentAttr) ?? '')
    const fallbackExtent = this.pageAxis === 'y' ? viewport.clientHeight : viewport.clientWidth
    const pageSize = Number.isFinite(parsedExtent) && parsedExtent > 0 ? parsedExtent : fallbackExtent
    const windowSize = this.pageAxis === 'y' ? window.innerHeight : window.innerWidth
    let current: Element | null = element
    while (current && current.parentElement && current.parentElement !== body) {
      const scrollSize = this.pageAxis === 'y' ? current.scrollHeight : current.scrollWidth
      const clientSize = this.pageAxis === 'y' ? current.clientHeight : current.clientWidth
      if (scrollSize > clientSize + NESTED_SCROLL_OVERFLOW_SLOP_PX) {
        if (scrollSize > windowSize || scrollSize > pageSize) {
          return current
        }
      }
      current = current.parentElement
    }
    return null
  }
}

export const bindGesturePageTurning = (renderer: IHtmlRenderer | undefined) => {
  if (!renderer || !BrowserCapabilities.isSupportTouch()) {
    return () => undefined
  }
  const gesture = new HtmlGesturePageTurning(renderer)
  gesture.initialize()
  return () => {
    void gesture.dispose()
  }
}
