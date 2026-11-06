import { EventNames, type IDocument } from '@foxycape/core/kernal'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import { getLayoutGeometry } from '@foxycape/core/mediaTypes/html/renderer/layout/resolveLayoutRoute'
import { resolveScrollLeftSign } from '@foxycape/core/mediaTypes/html/renderer/layout/geometry/scrollLeftAxis'
import {
  getMaxScrollLeft,
  HorizontalWheelAnimator,
  normalizeHorizontalWheelDelta,
  resolveHorizontalWheelDelta,
  shouldMapWheelToHorizontalScroll,
  shouldSmoothHorizontalWheel,
} from './wheelScroll'

const NO_OVERFLOW_SLOP_PX = 1

export class HtmlWheelScroll {
  private readonly injectedElements = new Set<Element>()
  private readonly listenerOptions: AddEventListenerOptions = { capture: true, passive: false }
  private readonly scrollListenerOptions: AddEventListenerOptions = { capture: true }
  private readonly animator = new HorizontalWheelAnimator()
  private scrollWatchTarget?: Element

  constructor(private readonly renderer: IHtmlRenderer) {}

  initialize = () => {
    this.bindScrollWatch(this.renderer.getScrollElement())
    this.bindElement(this.renderer.getScrollElement())
    const documents = this.renderer.getLoadedDocuments?.() ?? this.renderer.getDocuments?.() ?? []
    for (const doc of documents) {
      this.bindDocument(doc)
    }
    const events = this.renderer.owner.events
    events.on(EventNames.DocumentLoad, this.onDocumentLoad)
    events.on(EventNames.DocumentDisposing, this.onDocumentDisposing)
  }

  dispose = () => {
    const events = this.renderer.owner.events
    events.off(EventNames.DocumentLoad, this.onDocumentLoad)
    events.off(EventNames.DocumentDisposing, this.onDocumentDisposing)
    this.unbindScrollWatch()
    this.unbindElements([...this.injectedElements])
    this.animator.dispose()
  }

  private onDocumentLoad = (doc: IDocument) => {
    this.bindDocument(doc)
  }

  private onDocumentDisposing = (doc: IDocument) => {
    const documentElement = this.getDocumentElement(doc)
    if (documentElement) {
      this.unbindElements([documentElement])
    }
  }

  private bindDocument = (doc: IDocument) => {
    const documentElement = this.getDocumentElement(doc)
    if (documentElement) {
      this.bindElement(documentElement)
    }
  }

  private getDocumentElement = (doc: IDocument) => {
    const contentContainer = doc.getContentContainer?.()
    return contentContainer?.ownerDocument?.documentElement
  }

  private bindScrollWatch = (element: Element | undefined) => {
    this.unbindScrollWatch()
    if (!element) {
      return
    }
    element.addEventListener('scroll', this.handleTrustedScroll, this.scrollListenerOptions)
    this.scrollWatchTarget = element
  }

  private unbindScrollWatch = () => {
    if (!this.scrollWatchTarget) {
      return
    }
    this.scrollWatchTarget.removeEventListener('scroll', this.handleTrustedScroll, this.scrollListenerOptions)
    this.scrollWatchTarget = undefined
  }

  private handleTrustedScroll = (event: Event) => {
    if (!event.isTrusted) {
      return
    }
    const target = event.currentTarget
    const scrollLeft = target && 'scrollLeft' in target
      ? Number((target as HTMLElement).scrollLeft)
      : Number.NaN
    if (this.animator.ownsWrittenScroll(scrollLeft)) {
      return
    }
    this.animator.stop()
  }

  private bindElement = (element: Element | undefined) => {
    if (!element || this.injectedElements.has(element)) {
      return
    }
    element.addEventListener('wheel', this.handleWheel, this.listenerOptions)
    this.injectedElements.add(element)
  }

  private unbindElements = (elements: Element[]) => {
    for (const element of elements) {
      if (!this.injectedElements.has(element)) {
        continue
      }
      element.removeEventListener('wheel', this.handleWheel, this.listenerOptions)
      this.injectedElements.delete(element)
    }
  }

  private handleWheel = (event: WheelEvent) => {
    const geometry = getLayoutGeometry(this.renderer.htmlOptions)
    if (!shouldMapWheelToHorizontalScroll(geometry)) {
      return
    }
    const mapped = resolveHorizontalWheelDelta(event, geometry.blockSign)
    if (mapped === undefined) {
      return
    }
    const scrollElement = this.renderer.getScrollElement()
    if (!scrollElement || scrollElement.scrollWidth <= scrollElement.clientWidth + NO_OVERFLOW_SLOP_PX) {
      return
    }
    this.syncScrollLeftSign(scrollElement)
    const delta = normalizeHorizontalWheelDelta(event, mapped, scrollElement.clientWidth)
    event.preventDefault()
    this.animator.apply(scrollElement, delta, shouldSmoothHorizontalWheel(event, delta))
  }

  private syncScrollLeftSign = (element: HTMLElement) => {
    if (getComputedStyle(element).direction === 'rtl' && getMaxScrollLeft(element) < 1) {
      this.animator.useScrollLeftSign(1)
      return
    }
    this.animator.useScrollLeftSign(resolveScrollLeftSign(element))
  }
}

export const bindWheelHorizontalScroll = (renderer: IHtmlRenderer | undefined) => {
  if (!renderer) {
    return () => undefined
  }
  const wheelScroll = new HtmlWheelScroll(renderer)
  wheelScroll.initialize()
  return () => {
    wheelScroll.dispose()
  }
}
