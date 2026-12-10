import type { IDocument, Reader } from '@foxycape/core/kernal'
import { compareTagName } from '@foxycape/core/kernal/html/finder'
import { HtmlSettings } from '@foxycape/core/mediaTypes/html/HtmlSettings'
import { rendererHasPageLayout } from '@foxycape/core/mediaTypes/html/renderer/layout/applyLayoutClasses'
import { findOverlayIdAtClientPoint } from '@/services/mark/overlay'
import { MARK_HIGHLIGHT_ID_ATTR } from '@/services/mark/MarkConstants'
import { HtmlElementDetecter } from '@/mediaTypes/html/detecter'
import { HtmlTouchPageTurning } from '@/mediaTypes/html/flip/HtmlTouchPageTurning'
import { rectsLieEntirelyInFlipZones } from '@/mediaTypes/html/flip/markInFlipZone'
import { HTML_MARK_MASK_CLASS } from '@/mediaTypes/html/marker/HtmlMarkConstants'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'
import { isTouchUi } from '@/components/reader-chrome/touchUi'
import { ANCHOR_SELECTOR, FLIPPING_PAGE_ATTR } from '@/components/reader-chrome/constants'
import type { ReaderClickFormat } from '@/components/reader-chrome/interaction/readerClickFormat'
import { htmlFootnoteState } from './htmlFootnoteState'

const markFlipping = (element: Element) => {
  element.setAttribute(FLIPPING_PAGE_ATTR, 'true')
  window.setTimeout(() => {
    element.removeAttribute(FLIPPING_PAGE_ATTR)
  }, 50)
}

const isImageTarget = (element: Element) =>
  compareTagName(element.tagName, 'IMG') || compareTagName(element.tagName, 'IMAGE')

const openExternalUrl = (url: string) => {
  window.open(url, '_blank', 'noopener,noreferrer')
}

type HtmlImageOpener = {
  tryOpenImageFromTarget: (target: Element | null, doc?: IDocument) => Promise<boolean>
}

const hasHtmlImageOpener = (value: unknown): value is HtmlImageOpener =>
  !!value && typeof (value as HtmlImageOpener).tryOpenImageFromTarget === 'function'

const shortMarkPrefersMenu = (event: PointerEvent, container: HTMLElement, distance: number) => {
  const root = (event.target as Element | null)?.ownerDocument
  if (!root) {
    return false
  }
  const id = findOverlayIdAtClientPoint(
    root,
    HTML_MARK_MASK_CLASS,
    event.clientX,
    event.clientY,
    MARK_HIGHLIGHT_ID_ATTR,
  )
  if (!id) {
    return false
  }
  const masks = root.querySelectorAll<HTMLElement>(
    `.${HTML_MARK_MASK_CLASS}[${MARK_HIGHLIGHT_ID_ATTR}="${CSS.escape(id)}"]`,
  )
  const frame = event.view?.frameElement
  const frameLeft = frame instanceof HTMLElement ? frame.getBoundingClientRect().left : 0
  const containerLeft = container.getBoundingClientRect().left
  const spans = Array.from(masks, (mask) => {
    const box = mask.getBoundingClientRect()
    return {
      left: box.left + frameLeft - containerLeft,
      right: box.right + frameLeft - containerLeft,
    }
  })
  return rectsLieEntirelyInFlipZones(spans, container.clientWidth, distance)
}

export const createHtmlClickFormat = (reader: Reader): ReaderClickFormat => {
  const renderer = reader.getRenderer()
  const htmlRenderer = isHtmlRenderer(renderer) ? renderer : undefined
  const detecter = htmlRenderer ? new HtmlElementDetecter(htmlRenderer) : undefined
  const touchPageTurning = htmlRenderer ? new HtmlTouchPageTurning(htmlRenderer) : undefined
  const footnoteState = htmlFootnoteState(reader)

  return {
    isPageFlipMode: () =>
      !!htmlRenderer && rendererHasPageLayout(htmlRenderer.getRendererContainer()),
    contentDocuments: () => {
      const documents: Document[] = []
      for (const doc of htmlRenderer?.getLoadedDocuments() ?? []) {
        const owner = doc.getContentContainer()?.ownerDocument
        if (owner && !documents.includes(owner)) {
          documents.push(owner)
        }
      }
      return documents
    },
    pageNumber: () => undefined,
    allowMenuToggleWithoutDocument: true,
    isContentContainerTarget: (target) => {
      const element = target as Element | null
      return (
        !!element?.classList?.contains(HtmlSettings.FileContentContainerClassName) ||
        !!element?.classList?.contains(HtmlSettings.ContentsContainerCssName)
      )
    },
    onEdgeTap: () => {},
    handleContentClick: async (event, doc, chrome, hideFloatMenus) => {
      const element = event.target as Element | null
      if (!element) {
        return false
      }
      const closestAnchor = element.closest(ANCHOR_SELECTOR)
      if (closestAnchor && detecter && doc) {
        const footnote = await detecter.detectFootnote(doc, closestAnchor)
        if (footnoteState.value?.isFootnote && footnoteState.value.element === footnote?.element) {
          footnoteState.value = null
          hideFloatMenus()
          return true
        }
        if (footnote?.isFootnote) {
          footnoteState.value = footnote
          hideFloatMenus()
          return true
        }
        const link = await detecter.detectLink(doc, closestAnchor)
        if (link.isExternal && link.url) {
          openExternalUrl(link.url)
          hideFloatMenus()
          chrome.closeOverlays()
          return true
        }
        if (link.location) {
          link.location.storeCurrent = true
          link.location.from = 'internal-link'
          await reader.goto(link.location)
          hideFloatMenus()
          chrome.closeOverlays()
          return true
        }
      }
      if (footnoteState.value?.isFootnote) {
        footnoteState.value = null
        hideFloatMenus()
        return true
      }
      const htmlFlip = touchPageTurning ? await touchPageTurning.detect(event, doc) : undefined
      const preferShortMarkMenu =
        !!htmlFlip?.canFlipPage &&
        htmlFlip.distance != null &&
        !!htmlRenderer &&
        shortMarkPrefersMenu(event, htmlRenderer.getRendererContainer(), htmlFlip.distance)
      if (isImageTarget(element)) {
        const imageWidth = (element as HTMLElement).clientWidth
        const isSmallImage = !!htmlFlip?.distance && imageWidth < htmlFlip.distance
        if (htmlFlip?.canFlipPage && htmlFlip.direction && !isSmallImage) {
          if (preferShortMarkMenu) {
            return false
          }
          markFlipping(element)
          hideFloatMenus()
          await touchPageTurning?.flipPage(htmlFlip.direction)
          return true
        }
        if (
          isTouchUi() &&
          htmlRenderer &&
          hasHtmlImageOpener(htmlRenderer) &&
          (await htmlRenderer.tryOpenImageFromTarget(element, doc))
        ) {
          hideFloatMenus()
          return true
        }
      }
      if (htmlFlip?.canFlipPage && htmlFlip.direction) {
        if (preferShortMarkMenu) {
          return false
        }
        hideFloatMenus()
        await touchPageTurning?.flipPage(htmlFlip.direction)
        return true
      }
      return false
    },
    dispose: () => {
      void touchPageTurning?.dispose()
    },
  }
}
