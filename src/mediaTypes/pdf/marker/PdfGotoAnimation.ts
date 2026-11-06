import { EventNames } from '@foxycape/core/kernal/EventNames'
import type { IPdfRenderer } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfRenderer'

export const PDF_GOTO_ANIMATION_CLASS = 'keepcape-pdf-goto-animation'
export const PDF_GOTO_ANIMATION_MS = 2000
export const PDF_GOTO_ANIMATION_CSS = [
  '.keepcape-pdf-page--relative{position:relative;}',
  '@keyframes keepcape-pdf-goto-bg{0%,100%{background-color:transparent;}40%,60%{background-color:rgba(255,196,0,0.35);}}',
  `.${PDF_GOTO_ANIMATION_CLASS}{animation:keepcape-pdf-goto-bg ${PDF_GOTO_ANIMATION_MS}ms ease-in-out;}`,
].join('')
export const PDF_GOTO_ANIMATION_STYLE_ID = 'keepcape-pdf-goto-animation-style'

export type PlayGotoHighlightOptions = {
  removeElements?: boolean
}

type PageRenderedPayload = {
  pageNumber?: number
}

const isPageReadyForGeometry = (renderer: IPdfRenderer, pageNumber: number): boolean => {
  const pageView = renderer.getPageView(pageNumber) as
    | { div?: HTMLElement; renderingState?: number }
    | undefined
  const pageEl = pageView?.div
  if (!pageEl || pageEl.clientWidth <= 0 || pageEl.clientHeight <= 0) {
    return false
  }
  if (pageEl.getAttribute('data-loaded') === 'true') {
    return true
  }
  return pageView?.renderingState === 3
}

export const waitForPageRendered = (
  renderer: IPdfRenderer,
  pageNumber: number,
  timeoutMs = 2500,
): Promise<void> => {
  if (isPageReadyForGeometry(renderer, pageNumber)) {
    return Promise.resolve()
  }

  return new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) {
        return
      }
      settled = true
      renderer.owner.events.off(EventNames.PdfPageRendered, onRendered)
      window.clearTimeout(timer)
      resolve()
    }

    const onRendered = (payload: PageRenderedPayload) => {
      if (payload?.pageNumber === pageNumber) {
        finish()
      }
    }

    renderer.owner.events.on(EventNames.PdfPageRendered, onRendered)
    const timer = window.setTimeout(finish, timeoutMs)

    if (isPageReadyForGeometry(renderer, pageNumber)) {
      finish()
    }
  })
}

export const playGotoHighlightAnimation = (
  elements: Array<Element | null | undefined>,
  options?: PlayGotoHighlightOptions,
): void => {
  const nodes = elements.filter((el): el is HTMLElement => el instanceof HTMLElement)
  if (nodes.length === 0) {
    return
  }

  const doc = nodes[0].ownerDocument
  doc.querySelectorAll(`.${PDF_GOTO_ANIMATION_CLASS}`).forEach((el) => {
    el.classList.remove(PDF_GOTO_ANIMATION_CLASS)
  })

  for (const el of nodes) {
    el.classList.add(PDF_GOTO_ANIMATION_CLASS)
  }

  window.setTimeout(() => {
    for (const el of nodes) {
      if (!el.isConnected) {
        continue
      }
      if (options?.removeElements) {
        el.remove()
      } else {
        el.classList.remove(PDF_GOTO_ANIMATION_CLASS)
      }
    }
  }, PDF_GOTO_ANIMATION_MS)
}
