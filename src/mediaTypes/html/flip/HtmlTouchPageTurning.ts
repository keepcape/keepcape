import {
  BrowserCapabilities,
  type IDocument,
  type IRenderer,
  type PageDirection,
} from '@foxycape/core/kernal'
import { checkHasValidRange } from '@foxycape/core/kernal/html/selection'
import { HtmlSettings } from '@foxycape/core/mediaTypes/html/HtmlSettings'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import { getLayoutGeometry } from '@foxycape/core/mediaTypes/html/renderer/layout/resolveLayoutRoute'
import { shouldSuppressClickFlip } from './gesturePageTurning'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'

export type FlipPageDetectResult = {
  canFlipPage: boolean
  direction?: PageDirection
  axis?: 'x'
  distance?: number
}

export class HtmlTouchPageTurning {
  constructor(private readonly renderer: IHtmlRenderer) {}

  getFlipDistance = (e: PointerEvent, doc?: IDocument): FlipPageDetectResult => {
    const container = this.renderer.getRendererContainer()
    const isPageMode = getLayoutGeometry(this.renderer.htmlOptions).flipMode == 'page'
    const ownerDocument = (e.target as Element | null)?.ownerDocument
    if (
      !e ||
      !isPageMode ||
      !BrowserCapabilities.isSupportTouch() ||
      shouldSuppressClickFlip() ||
      (ownerDocument && checkHasValidRange(ownerDocument))
    ) {
      return { canFlipPage: false }
    }

    const contentsContainer = container.querySelector(`.${HtmlSettings.ContentsContainerCssName}`)
    if (
      !doc &&
      e.target != container &&
      e.target != contentsContainer
    ) {
      return { canFlipPage: false }
    }

    let clientX = e.clientX
    const view = e.view
    if (view?.frameElement) {
      const frameRect = (view.frameElement as HTMLElement).getBoundingClientRect()
      clientX = e.clientX + frameRect.left
    }
    const containerX = clientX - container.getBoundingClientRect().left

    const distance = container.clientWidth / 4
    const rtl = isHorizontalRtlPageProgression(this.renderer)
    if (containerX <= distance) {
      return { canFlipPage: true, axis: 'x', direction: rtl ? 'next' : 'previous', distance }
    }
    if (containerX >= distance * 3) {
      return { canFlipPage: true, axis: 'x', direction: rtl ? 'previous' : 'next', distance }
    }
    return { canFlipPage: false, axis: 'x', distance }
  }

  detect = async (e: PointerEvent, doc?: IDocument): Promise<FlipPageDetectResult> =>
    this.getFlipDistance(e, doc)

  flipPage = async (direction: PageDirection) => {
    const navigator = this.renderer.pagingNavigator
    if (!navigator) {
      return
    }
    if (direction == 'previous') {
      await navigator.gotoPreviousPage({ trigger: 'user', triggerType: 'touch' })
      return
    }
    if (direction == 'next') {
      await navigator.gotoNextPage({ trigger: 'user', triggerType: 'touch' })
    }
  }

  dispose = async () => {}
}

/** Horizontal page-mode RTL: next page sits on the left, previous on the right. */
export const isHorizontalRtlPageProgression = (renderer: IRenderer | null | undefined) => {
  if (!isHtmlRenderer(renderer)) {
    return false
  }
  const geometry = getLayoutGeometry(renderer.htmlOptions)
  return geometry.flipMode === 'page' && geometry.pageAxis === 'x' && geometry.usesRtlPageStart
}
