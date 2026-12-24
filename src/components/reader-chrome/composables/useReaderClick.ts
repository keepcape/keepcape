import { EventNames, type IDocument, type Reader } from '@foxycape/core/kernal'
import { compareTagName } from '@foxycape/core/kernal/html/finder'
import { calcCursorPosition } from '@foxycape/core/kernal/html/geometry'
import { checkHasValidRange } from '@foxycape/core/kernal/html/selection'
import { emitForeignPointer, shouldSuppressDismissClick } from '@/composables'
import type { IMarker } from '@/services/mark/IMarker'
import { ANCHOR_SELECTOR } from '@/reader-api/interaction/clickConstants'
import {
  createEmptyClickFormat,
  type ReaderClickFormat,
} from '@/reader-api/interaction/readerClickFormat'
import {
  FLIP_NEXT_CLASS,
  FLIP_PREV_CLASS,
  FLOAT_MENU_TOGGLE_MS,
} from '../constants'
import { isTouchUi } from '../touchUi'
import type { ReaderChromeState } from './useReaderChromeState'

type ClickPayload = PointerEvent | MouseEvent | { e: Event; reader?: Reader }

const MIDDLE_ZONE_DIVISOR = 4
const TAP_SLOP_PX = 10

export const canShowFlipButtons = (reader: Reader) => {
  const renderer = reader.getRenderer() as
    | {
        getPageView?: unknown
        layout?: { scrollMode?: string }
        getRendererContainer?: () => HTMLElement | undefined
      }
    | undefined
  if (!renderer) {
    return false
  }
  if (typeof renderer.getPageView === 'function') {
    return renderer.layout?.scrollMode !== 'vertical'
  }
  const container = renderer.getRendererContainer?.()
  return !!container?.className.split(/\s+/).some((name) => name.startsWith('layout-page-'))
}

const toPointerEvent = (payload: ClickPayload): { event: PointerEvent; doc?: IDocument } => {
  if (payload && typeof payload === 'object' && 'e' in payload) {
    return { event: payload.e as PointerEvent }
  }
  return { event: payload as PointerEvent }
}

export const bindReaderClick = (options: {
  reader: Reader
  getMarker: () => IMarker | undefined
  chrome: ReaderChromeState
  hostEl: HTMLElement
  format?: ReaderClickFormat
}) => {
  const { reader, chrome, hostEl } = options
  const format = options.format ?? createEmptyClickFormat()
  let canShowFloatMenus = false
  let changeShowFloatMenusTimer: number | null = null
  let menuToggleArmed = false
  let gestureSeq = 0
  let dismissGestureSeq = 0
  let pointerDownX = 0
  let pointerDownY = 0
  const armMenuToggleTimer = window.setTimeout(() => {
    menuToggleArmed = true
  }, 400)

  const isFlipPageButton = (element: Element) =>
    !!element.closest(`.${FLIP_PREV_CLASS}, .${FLIP_NEXT_CLASS}`)

  const hideFloatMenus = () => {
    canShowFloatMenus = false
    chrome.setFloatMenus(false)
  }

  const scheduleToggleFloatMenus = () => {
    if (changeShowFloatMenusTimer) {
      window.clearTimeout(changeShowFloatMenusTimer)
      changeShowFloatMenusTimer = null
    }
    if (!canShowFloatMenus) {
      return
    }
    changeShowFloatMenusTimer = window.setTimeout(() => {
      changeShowFloatMenusTimer = null
      if (!canShowFloatMenus || !chrome.isCompact.value) {
        return
      }
      chrome.toggleFloatMenus()
    }, FLOAT_MENU_TOGGLE_MS)
  }

  const notifyIfLastPage = () => {
    if (!format.isPageFlipMode()) {
      return
    }
    const renderer = reader.getRenderer() as {
      getLastVisibleDocument?: () => IDocument | undefined
      getDocuments?: () => IDocument[]
    } | undefined
    const lastVisible = renderer?.getLastVisibleDocument?.()
    const documents = renderer?.getDocuments?.() ?? []
    if (lastVisible && documents.length > 0 && lastVisible === documents[documents.length - 1]) {
      reader.notifier.info(
        reader.locale.getText('navigotor_alreadyislastpage', 'You have reached the end of the book.'),
      )
    }
  }

  const isInMiddleZone = (event: PointerEvent) => {
    const cursor = calcCursorPosition(event, hostEl)
    if (!cursor.visible) {
      return true
    }
    const rect = hostEl.getBoundingClientRect()
    const divide = rect.width / MIDDLE_ZONE_DIVISOR
    return cursor.left > rect.left + divide && cursor.left < rect.left + divide * (MIDDLE_ZONE_DIVISOR - 1)
  }

  const hasActiveSelection = (event: PointerEvent) => {
    const ownerDocument = (event.target as Element | null)?.ownerDocument
    return !!ownerDocument && checkHasValidRange(ownerDocument)
  }

  const contentSelectionDocuments = (event?: PointerEvent) => {
    const documents: Document[] = []
    const push = (doc: Document | null | undefined) => {
      if (doc && !documents.includes(doc)) {
        documents.push(doc)
      }
    }
    for (const doc of format.contentDocuments()) {
      push(doc)
    }
    push(reader.getRenderer()?.getRendererContainer()?.ownerDocument)
    push((event?.target as Node | null)?.ownerDocument)
    return documents
  }

  const hasContentSelection = (event?: PointerEvent) =>
    contentSelectionDocuments(event).some((doc) => checkHasValidRange(doc))

  const clearContentSelections = (event?: PointerEvent) => {
    for (const doc of contentSelectionDocuments(event)) {
      doc.getSelection()?.removeAllRanges()
    }
  }

  const isMarkToolbarOpen = () => {
    const root = reader.getRootContainer() ?? hostEl
    const toolbar = root.querySelector('[data-mark-toolbar]')
    return toolbar instanceof HTMLElement && getComputedStyle(toolbar).display !== 'none'
  }

  const isDismissingSelection = () => dismissGestureSeq !== 0 && dismissGestureSeq === gestureSeq

  const isTapFromPointerDown = (event: PointerEvent) => {
    const dx = event.clientX - pointerDownX
    const dy = event.clientY - pointerDownY
    return dx * dx + dy * dy <= TAP_SLOP_PX * TAP_SLOP_PX
  }

  const findMarkHit = async (event: PointerEvent, doc?: IDocument) => {
    const marker = options.getMarker()
    if (!marker) {
      return undefined
    }
    return marker.findMark({
      element: event.target as Element,
      offsetX: event.offsetX,
      offsetY: event.offsetY,
      clientX: event.clientX,
      clientY: event.clientY,
      pageNumber: format.pageNumber(doc),
    })
  }

  const tryToggleSystemStatusBar = (event: PointerEvent) => {
    if (!isTouchUi() || !menuToggleArmed || event.isTrusted === false) {
      return
    }
    if (!isInMiddleZone(event) || !isTapFromPointerDown(event) || hasActiveSelection(event)) {
      return
    }
    chrome.toggleSystemStatusBar()
  }

  const tryToggleFloatMenus = (event: PointerEvent, doc?: IDocument) => {
    if (!menuToggleArmed) {
      return
    }
    if (!chrome.isCompact.value) {
      tryToggleSystemStatusBar(event)
      return
    }
    if (event.isTrusted === false) {
      return
    }
    if (!doc && !format.allowMenuToggleWithoutDocument) {
      return
    }
    if (chrome.searchQuickNavigator.value) {
      hideFloatMenus()
      return
    }
    if (hasActiveSelection(event)) {
      hideFloatMenus()
      return
    }
    if (!chrome.showFloatMenus.value && !isInMiddleZone(event)) {
      if (!doc) {
        format.onEdgeTap()
        notifyIfLastPage()
      }
      return
    }
    if (!isTapFromPointerDown(event)) {
      return
    }
    canShowFloatMenus = true
    scheduleToggleFloatMenus()
  }

  const executeClick = async (event: PointerEvent, doc?: IDocument) => {
    if (shouldSuppressDismissClick()) {
      event.preventDefault?.()
      return
    }
    const element = event.target as Element | null
    if (!element) {
      return
    }
    canShowFloatMenus = false

    if (isFlipPageButton(element)) {
      hideFloatMenus()
      chrome.closeOverlays()
      return
    }

    if (
      chrome.isCompact.value &&
      chrome.showFloatMenus.value &&
      isTapFromPointerDown(event)
    ) {
      hideFloatMenus()
      return
    }

    if (isDismissingSelection() && isTapFromPointerDown(event)) {
      dismissGestureSeq = 0
      clearContentSelections(event)
      hideFloatMenus()
      return
    }

    const closestAnchor = element.closest(ANCHOR_SELECTOR)
    if (closestAnchor) {
      event.preventDefault?.()
    }

    if (await format.handleContentClick(event, doc, chrome, hideFloatMenus)) {
      return
    }

    const markHit = await findMarkHit(event, doc)
    if (markHit || compareTagName(element.tagName, 'A')) {
      hideFloatMenus()
      return
    }

    tryToggleFloatMenus(event, doc)
  }

  const onDocumentClick = (event: PointerEvent, doc?: IDocument) => {
    emitForeignPointer(event)
    const element = event.target as Element | null
    if (element?.closest(ANCHOR_SELECTOR)) {
      event.preventDefault()
    }
    void executeClick(event, doc)
  }

  const onReaderClick = (payload: ClickPayload) => {
    emitForeignPointer(payload)
    const { event } = toPointerEvent(payload)
    if (event.target && isFlipPageButton(event.target as Element)) {
      return
    }
    const rendererContainer = reader.getRenderer()?.getRendererContainer()
    const isContainerClick =
      event.target === rendererContainer || format.isContentContainerTarget(event.target)
    if (isContainerClick) {
      void executeClick(event as PointerEvent)
    }
  }

  const onPointerDown = (payload: unknown) => {
    emitForeignPointer(payload)
    gestureSeq += 1
    const event =
      payload && typeof payload === 'object' && (payload as Event).type === 'pointerdown'
        ? (payload as PointerEvent)
        : null
    if (!event) {
      dismissGestureSeq = 0
      return
    }
    pointerDownX = event.clientX
    pointerDownY = event.clientY
    dismissGestureSeq =
      isMarkToolbarOpen() || hasActiveSelection(event) || hasContentSelection(event)
        ? gestureSeq
        : 0
  }

  reader.events.on(EventNames.DocumentClick, onDocumentClick)
  reader.events.on(EventNames.ReaderClick, onReaderClick)
  reader.events.on(EventNames.Pointerdown, onPointerDown)

  return () => {
    window.clearTimeout(armMenuToggleTimer)
    if (changeShowFloatMenusTimer) {
      window.clearTimeout(changeShowFloatMenusTimer)
      changeShowFloatMenusTimer = null
    }
    reader.events.off(EventNames.DocumentClick, onDocumentClick)
    reader.events.off(EventNames.ReaderClick, onReaderClick)
    reader.events.off(EventNames.Pointerdown, onPointerDown)
    format.dispose()
  }
}
