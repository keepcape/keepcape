import type { IDocument, Reader } from '@foxycape/core/kernal'
import { compareTagName } from '@foxycape/core/kernal/html/finder'
import { HtmlSettings } from '@foxycape/core/mediaTypes/html/HtmlSettings'
import { rendererHasPageLayout } from '@foxycape/core/mediaTypes/html/renderer/layout/applyLayoutClasses'
import { HtmlElementDetecter } from '@/mediaTypes/html/detecter'
import { HtmlTouchPageTurning } from '@/mediaTypes/html/flip/HtmlTouchPageTurning'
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
      if (isImageTarget(element)) {
        const imageWidth = (element as HTMLElement).clientWidth
        const isSmallImage = !!htmlFlip?.distance && imageWidth < htmlFlip.distance
        if (htmlFlip?.canFlipPage && htmlFlip.direction && !isSmallImage) {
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
