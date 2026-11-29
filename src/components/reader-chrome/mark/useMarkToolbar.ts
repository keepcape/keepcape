import {
  BrowserCapabilities,
  EventNames,
  type IDocument,
  type Reader,
} from '@foxycape/core/kernal'
import { MARK_COLORS_TABLE } from '@/mark/MarkConstants'
import type { IMarker } from '@/mark/IMarker'
import type { Mark } from '@/mark/Mark'
import type { MarkStyleName } from '@/mark/types'
import type { IKVStorage } from '@/storage/IKVStorage'
import { getHostContext, hasHostContext } from '@/hostContext'
import { SpeechLocation } from '@/services/tts'
import {
  applyContainerInset,
  calcToolbarPosition,
  calcToolbarPositionFromRect,
  DEFAULT_TOOLBAR_CONTAINER_INSET,
  toRect,
} from '@foxycape/core/kernal/html/geometry'
import { nextTick, onBeforeUnmount, reactive, ref, type Ref } from 'vue'
import { getSafeViewportRect, useHistoryLayer } from '@/composables'
import { getTextOffsetInElement } from '@foxycape/core/kernal/html/selection'
import type { FulltextTextScope } from '@/fulltext-translate'
import { isDomElement, isDomNode } from '@foxycape/core/kernal/html/realm'
import { createSelectionCitation, type AiDraft, type DocumentCitation } from '@/ai/chat'
import { collectExplainContext, resolveSelectionNav } from '@/fulltext-translate/unstuck/collectExplainContext'
import { getSimpleId } from '@/mediaTypes/relatedId'
import type { ExplainPassageBookContext } from '@/fulltext-translate/unstuck/explainPassage'
import type { LookupWordBookContext } from '@/fulltext-translate/unstuck/lookupWord'
import type { ITranslateMarker } from '@/mediaTypes/translate/ITranslateMarker'
import type { TranslateMark } from '@/services/translator'
import { copyToClipboard } from '@/lib/clipboard'
import { createMarkToolbarMedia } from './media/createMarkToolbarMedia'
import {
  buildQuickColorList,
  colorListStorageKey,
  insertQuickColor,
  isSameMarkColor,
  normalizeMarkColor,
  PREDEFINE_MARK_COLORS,
  QUICK_MARK_COLOR_COUNT,
} from './markToolbarColors'
import {
  MARK_TOOLBAR_OVERLAY_ATTR,
  MARK_TOOLBAR_SCROLL_ATTR,
  type MarkToolbarAnchor,
  type MarkToolbarMedia,
} from './types'

/** Room under a touch selection so native handles do not cover the toolbar. */
const TOUCH_SELECTION_HANDLE_CLEARANCE = 24
/** Same default bias as calcToolbarPositionFromRect, so panels keep the toolbar gutter. */
const TOOLBAR_POSITION_BIAS = 5
const MARK_PANEL_MAX_HEIGHT_VAR = '--mark-panel-max-h'

const clearPanelBox = (toolbar: HTMLElement) => {
  toolbar.style.maxWidth = ''
  toolbar.style.removeProperty(MARK_PANEL_MAX_HEIGHT_VAR)
}

const fitPanelBox = (
  toolbar: HTMLElement,
  placeable: { width: number; height: number },
) => {
  const maxWidth = Math.max(0, placeable.width - TOOLBAR_POSITION_BIAS * 2)
  const maxHeight = Math.max(0, placeable.height - TOOLBAR_POSITION_BIAS * 2)
  toolbar.style.maxWidth = `${maxWidth}px`
  toolbar.style.setProperty(MARK_PANEL_MAX_HEIGHT_VAR, `${maxHeight}px`)
  void toolbar.offsetWidth
}

const panelPlaceableRect = (raw: DOMRect) => {
  const safe = getSafeViewportRect()
  const left = Math.max(raw.left, safe.left)
  const top = Math.max(raw.top, safe.top)
  const right = Math.min(raw.right, safe.right)
  const bottom = Math.min(raw.bottom, safe.bottom)
  const clipped =
    right > left && bottom > top
      ? toRect({ left, top, width: right - left, height: bottom - top })
      : toRect(raw)
  return applyContainerInset(clipped, DEFAULT_TOOLBAR_CONTAINER_INSET)
}

const insetForPlaceable = (
  raw: DOMRect,
  placeable: { left: number; top: number; width: number; height: number },
) => ({
  left: Math.max(0, placeable.left - raw.left),
  top: Math.max(0, placeable.top - raw.top),
  right: Math.max(0, raw.right - (placeable.left + placeable.width)),
  bottom: Math.max(0, raw.bottom - (placeable.top + placeable.height)),
})

/** Show after pointerup. Replaces a pending touch-selection timer from the same gesture. */
const POINTER_UP_SHOW_DELAY = 20
/**
 * Wait until a touch selection stops changing.
 * iOS selection handles often never emit pointerup or pointercancel.
 */
const TOUCH_SELECTION_SHOW_DELAY = 300

const resolveSelectionFileIndex = async (reader: Reader, url?: string) => {
  if (!url) {
    return undefined
  }
  try {
    const documents = await reader.getFileParser()?.getTextDocuments()
    const index = documents?.findIndex((item) => item.url === url)
    return index != null && index >= 0 ? index : undefined
  } catch {
    return undefined
  }
}

const resolveSelectionOffsets = (range: Range | null, contentRoot?: Element | null) => {
  const root =
    contentRoot ??
    (range?.startContainer.ownerDocument?.body as Element | undefined)
  if (!range || !root) {
    return {}
  }
  return {
    startTextOffset: getTextOffsetInElement(root, range.startContainer, range.startOffset),
    endTextOffset: getTextOffsetInElement(root, range.endContainer, range.endOffset),
  }
}

export type MarkToolbarPanelMode = 'toolbar' | 'note' | 'colors' | 'translate' | 'explain' | 'lookup' | 'settings'

export type MarkToolbarMotion = {
  capture: () => void
  play: (reuseAnchor?: boolean) => void
  prepareEnter: () => void
  enter: () => void
  resetEnter: () => void
}

export type MarkToolbarState = {
  visible: boolean
  left: number
  top: number
  activeStyle: MarkStyleName | ''
  activeColor: string
  defaultColor: string
  markId: string
  colors: string[]
  panelMode: MarkToolbarPanelMode
  translateSourceText: string
  translateAnchor: TranslateMark | null
  explainSourceText: string
  explainBook: ExplainPassageBookContext | null
  explainCitation: DocumentCitation | null
  explainSimpleId: string
  explainMarkId: string
  lookupSourceText: string
  lookupBook: LookupWordBookContext | null
  lookupCitation: DocumentCitation | null
  lookupSimpleId: string
  lookupMarkId: string
}

export const useMarkToolbar = (options: {
  reader: Reader
  getMarker: () => IMarker | undefined
  getTranslateMarker?: () => ITranslateMarker | undefined
  hostEl: Ref<HTMLElement | null>
  t: (key: string, fallback: string) => string
  media?: MarkToolbarMedia
  motion?: MarkToolbarMotion
  onOpenAi?: (draft: AiDraft) => void
  onSpeakFromHere?: (location: SpeechLocation) => void
  getTtsTextScope?: () => FulltextTextScope
}) => {
  const media = options.media ?? createMarkToolbarMedia(options.reader)
  if (!media) {
    throw new Error('mark toolbar media is not registered')
  }

  const state = reactive<MarkToolbarState>({
    visible: false,
    left: 0,
    top: 0,
    activeStyle: 'mark_pen',
    activeColor: PREDEFINE_MARK_COLORS[0],
    defaultColor: media.getDefaultColor('mark_pen'),
    markId: '',
    colors: [...PREDEFINE_MARK_COLORS].slice(0, QUICK_MARK_COLOR_COUNT),
    panelMode: 'toolbar',
    translateSourceText: '',
    translateAnchor: null,
    explainSourceText: '',
    explainBook: null,
    explainCitation: null,
    explainSimpleId: '',
    explainMarkId: '',
    lookupSourceText: '',
    lookupBook: null,
    lookupCitation: null,
    lookupSimpleId: '',
    lookupMarkId: '',
  })

  const toolbarEl = ref<HTMLElement | null>(null)
  let activeRange: Range | null = null
  let clickAnchor: Element | null = null
  let isPointerDown = false
  let pointerDownType: string | undefined
  let clickedToolbar = false
  let showTimer: number | null = null
  let toggleCloseMarkId = ''
  let clearToggleCloseTimer: number | null = null
  let dismissedOutsideToolbar = false
  let lastStyle: MarkStyleName = 'mark_pen'
  let suppressOutsideHide = false
  let suppressOutsideHideTimer: number | null = null
  let cachedBaseRect: {
    left: number
    top: number
    width: number
    height: number
  } | null = null
  let anchorHasTouchHandles = false

  const getMarker = (): IMarker | undefined => options.getMarker()

  const isEditableTarget = (target: EventTarget | null): boolean => {
    if (!isDomElement(target)) {
      return false
    }
    return Boolean(
      target.closest(
        'textarea, input, [contenteditable="true"], [data-mark-notes-panel], [data-translate-panel], [data-explain-passage-panel], [data-lookup-word-panel]',
      ),
    )
  }

  const isScrollableToolbarTarget = (target: EventTarget | null): boolean => {
    if (!isDomElement(target)) {
      return false
    }
    const scroller = target.closest(`[${MARK_TOOLBAR_SCROLL_ATTR}]`)
    if (!(scroller instanceof HTMLElement)) {
      return false
    }
    return scroller.scrollWidth > scroller.clientWidth
  }

  const shouldPreserveToolbarDefault = (target: EventTarget | null): boolean =>
    isEditableTarget(target) || isScrollableToolbarTarget(target)

  const isToolbarEventTarget = (target: EventTarget | null | undefined): boolean => {
    if (!target || !isDomNode(target)) {
      return false
    }
    const el = isDomElement(target) ? target : target.parentElement
    if (!el) {
      return false
    }
    if (toolbarEl.value?.contains(el)) {
      return true
    }
    return Boolean(el.closest(`[${MARK_TOOLBAR_OVERLAY_ATTR}]`))
  }

  const isSelectionInToolbar = (): boolean => {
    const node = media.getHostDocument()?.getSelection()?.anchorNode
    if (!node) {
      return false
    }
    return isToolbarEventTarget(node)
  }

  const shouldDeferNativeCopy = (target: EventTarget | null): boolean =>
    isEditableTarget(target) || isSelectionInToolbar()

  const resetNoteState = () => {
    state.panelMode = 'toolbar'
    state.translateSourceText = ''
    state.translateAnchor = null
    state.explainSourceText = ''
    state.explainBook = null
    state.explainCitation = null
    state.explainSimpleId = ''
    state.explainMarkId = ''
    state.lookupSourceText = ''
    state.lookupBook = null
    state.lookupCitation = null
    state.lookupSimpleId = ''
    state.lookupMarkId = ''
  }

  const isStickyPanel = () =>
    state.panelMode === 'translate' || state.panelMode === 'explain' || state.panelMode === 'lookup'

  const getStorage = async (): Promise<IKVStorage | undefined> => {
    try {
      return getHostContext().storage.kv
    } catch {
      return undefined
    }
  }

  const styleDefaultColor = (styleName: MarkStyleName) => {
    const fromMarker = getMarker()?.getDefaultColor('drawline', styleName)
    return normalizeMarkColor(
      fromMarker || media.getDefaultColor(styleName) || PREDEFINE_MARK_COLORS[0],
    )
  }

  const refreshQuickColors = async (
    styleName: MarkStyleName,
    optionsForList?: { currentColor?: string; customColor?: string },
  ) => {
    const defaultColor = styleDefaultColor(styleName)
    state.defaultColor = defaultColor
    const storage = await getStorage()
    const storedList = storage
      ? await storage.get<string[]>(MARK_COLORS_TABLE, colorListStorageKey(styleName))
      : null
    state.colors = buildQuickColorList({
      storedList,
      currentColor: optionsForList?.currentColor,
      customColor: optionsForList?.customColor,
      defaultColor,
    })
  }

  const loadSavedColor = async (styleName: MarkStyleName): Promise<string> => {
    const defaultColor = styleDefaultColor(styleName)
    const storage = await getStorage()
    const saved = storage ? await storage.get<string>(MARK_COLORS_TABLE, styleName) : undefined
    if (saved) {
      return normalizeMarkColor(saved)
    }
    return defaultColor
  }

  const persistColorChoice = async (styleName: MarkStyleName, color: string) => {
    const normalized = normalizeMarkColor(color)
    const defaultColor = styleDefaultColor(styleName)
    if (isSameMarkColor(normalized, defaultColor)) {
      await refreshQuickColors(styleName, { currentColor: normalized })
    } else {
      state.colors = insertQuickColor(state.colors, normalized, defaultColor)
    }
    const storage = await getStorage()
    if (!storage) {
      return
    }
    await storage.set(MARK_COLORS_TABLE, styleName, normalized)
    await storage.set(MARK_COLORS_TABLE, colorListStorageKey(styleName), [...state.colors])
  }

  const restoreColorsForStyle = async (styleName: MarkStyleName, preferredColor?: string) => {
    const defaultColor = styleDefaultColor(styleName)
    state.defaultColor = defaultColor
    if (preferredColor) {
      state.activeColor = normalizeMarkColor(preferredColor)
    } else {
      state.activeColor = await loadSavedColor(styleName)
    }
    await refreshQuickColors(styleName, {
      currentColor: state.activeColor,
      customColor: preferredColor,
    })
  }

  const clearSuppressOutsideHide = () => {
    suppressOutsideHide = false
    if (suppressOutsideHideTimer) {
      window.clearTimeout(suppressOutsideHideTimer)
      suppressOutsideHideTimer = null
    }
  }

  const armSuppressOutsideHide = () => {
    clearSuppressOutsideHide()
    suppressOutsideHide = true
  }

  const shouldIgnoreOutsideHide = (): boolean => {
    if (!suppressOutsideHide) {
      return false
    }
    clearSuppressOutsideHide()
    return true
  }

  const SYSTEM_MENU_STYLE_ID = 'keepcape-suppress-system-menu'
  const guardedDocs = new Set<Document>()
  let lastSystemMenuDisabled = false

  const applySystemMenuDisabled = (disabled: boolean) => {
    if (disabled === lastSystemMenuDisabled) {
      return
    }
    lastSystemMenuDisabled = disabled
    if (!hasHostContext()) {
      return
    }
    void getHostContext().setSystemMenuDisabled?.(disabled)
  }

  const injectSystemMenuStyle = (doc: Document) => {
    if (doc.getElementById(SYSTEM_MENU_STYLE_ID)) {
      return
    }
    const style = doc.createElement('style')
    style.id = SYSTEM_MENU_STYLE_ID
    style.textContent =
      'html, body { -webkit-touch-callout: none; } input, textarea, [contenteditable="true"] { -webkit-touch-callout: default; }'
    ;(doc.head ?? doc.documentElement).appendChild(style)
  }

  const onContextMenuCapture = (e: Event) => {
    if (isEditableTarget(e.target)) {
      return
    }
    if (state.visible || media.getActiveRange()) {
      e.preventDefault()
    }
  }

  const releaseContentGuards = () => {
    for (const doc of guardedDocs) {
      doc.removeEventListener('contextmenu', onContextMenuCapture, true)
    }
    guardedDocs.clear()
  }

  const syncContentGuards = () => {
    const live = new Set(media.getContentDocuments())
    for (const doc of [...guardedDocs]) {
      if (!live.has(doc)) {
        doc.removeEventListener('contextmenu', onContextMenuCapture, true)
        guardedDocs.delete(doc)
      }
    }
    for (const doc of live) {
      injectSystemMenuStyle(doc)
      if (!guardedDocs.has(doc)) {
        doc.addEventListener('contextmenu', onContextMenuCapture, true)
        guardedDocs.add(doc)
      }
    }
  }

  const hide = (clearSelection = false) => {
    clearSuppressOutsideHide()
    options.motion?.resetEnter()
    cachedBaseRect = null
    anchorHasTouchHandles = false
    state.visible = false
    state.markId = ''
    state.activeStyle = lastStyle
    activeRange = null
    clickAnchor = null
    clickedToolbar = false
    resetNoteState()
    if (clearSelection) {
      for (const doc of media.getContentDocuments()) {
        doc.getSelection()?.removeAllRanges()
      }
    }
    if (!media.getActiveRange()) {
      applySystemMenuDisabled(false)
    }
  }

  useHistoryLayer(
    () => state.visible,
    () => hide(),
  )
  useHistoryLayer(
    () => state.visible && state.panelMode !== 'toolbar',
    () => {
      const shouldReposition = state.panelMode !== 'toolbar'
      if (shouldReposition) {
        options.motion?.capture()
      }
      state.panelMode = 'toolbar'
      if (!shouldReposition) {
        return
      }
      void nextTick(() => {
        options.motion?.play(true)
      })
    },
  )

  const getPositionContainer = (): HTMLElement | null =>
    options.reader.getRenderer()?.getRendererContainer() ?? options.hostEl.value

  const getMountElement = (): HTMLElement | null =>
    options.reader.getRootContainer() ?? options.hostEl.value

  const toMountPoint = (left: number, top: number) => {
    const mount = getMountElement()
    if (!mount) {
      return { left, top }
    }
    const rect = mount.getBoundingClientRect()
    return {
      left: left - rect.left + mount.scrollLeft,
      top: top - rect.top + mount.scrollTop,
    }
  }

  const applyCenteredPosition = (): { left: number; top: number } | false => {
    const container = getPositionContainer()
    const toolbar = toolbarEl.value
    if (!container || !toolbar) {
      return false
    }
    const placeable = panelPlaceableRect(container.getBoundingClientRect())
    fitPanelBox(toolbar, placeable)
    const width = toolbar.offsetWidth
    const height = toolbar.offsetHeight
    const maxLeft = placeable.left + Math.max(0, placeable.width - width)
    const maxTop = placeable.top + Math.max(0, placeable.height - height)
    const left = Math.min(
      maxLeft,
      placeable.left + Math.max(0, (placeable.width - width) / 2),
    )
    const top = Math.min(
      maxTop,
      placeable.top + Math.max(0, (placeable.height - height) / 2),
    )
    const local = toMountPoint(left, top)
    state.left = local.left
    state.top = local.top
    return local
  }

  const applyPosition = (
    anchor: MarkToolbarAnchor,
    reuseAnchor = false,
  ): { left: number; top: number } | false => {
    if (state.panelMode === 'settings') {
      return applyCenteredPosition()
    }
    const container = getPositionContainer()
    const toolbar = toolbarEl.value
    if (!container || !toolbar) {
      return false
    }
    const limitToPlaceable = state.panelMode !== 'toolbar'
    const raw = limitToPlaceable ? container.getBoundingClientRect() : null
    const placeable = raw ? panelPlaceableRect(raw) : null
    if (placeable) {
      fitPanelBox(toolbar, placeable)
    } else {
      clearPanelBox(toolbar)
      void toolbar.offsetWidth
    }
    const preferPosition = media.getPreferPosition?.() ?? 'bottom'
    const belowClearance =
      anchorHasTouchHandles && activeRange ? TOUCH_SELECTION_HANDLE_CLEARANCE : 0

    if (reuseAnchor && cachedBaseRect) {
      const containerRect =
        placeable ??
        applyContainerInset(toRect(container.getBoundingClientRect()), DEFAULT_TOOLBAR_CONTAINER_INSET)
      const pos = calcToolbarPositionFromRect(
        containerRect,
        cachedBaseRect,
        toolbar,
        preferPosition,
        undefined,
        belowClearance,
      )
      if (!pos.visible) {
        return false
      }
      const local = toMountPoint(pos.left, pos.top)
      state.left = local.left
      state.top = local.top
      return local
    }

    const pos = calcToolbarPosition(
      container,
      anchor,
      toolbar,
      preferPosition,
      media.getFlipMode?.(),
      raw && placeable ? insetForPlaceable(raw, placeable) : DEFAULT_TOOLBAR_CONTAINER_INSET,
      belowClearance,
    )
    if (!pos.visible) {
      cachedBaseRect = null
      return false
    }
    cachedBaseRect = pos.baseRect ?? null
    const local = toMountPoint(pos.left, pos.top)
    state.left = local.left
    state.top = local.top
    return local
  }

  const revealAtAnchor = async (anchor: MarkToolbarAnchor | null, wasVisible: boolean) => {
    if (wasVisible) {
      state.visible = true
      await nextTick()
      if (anchor) {
        options.motion?.play()
      }
      return
    }
    options.motion?.prepareEnter()
    state.visible = true
    await nextTick()
    if (!anchor || applyPosition(anchor) === false) {
      hide()
      return
    }
    await nextTick()
    options.motion?.enter()
  }

  const showForRange = async (range: Range) => {
    const wasVisible = state.visible
    try {
      activeRange = range.cloneRange()
    } catch {
      activeRange = range
    }
    state.markId = ''
    state.activeStyle = lastStyle
    resetNoteState()
    clickAnchor = null
    await restoreColorsForStyle(lastStyle)
    const anchor = media.getAnchor({ range: activeRange }) ?? activeRange
    await revealAtAnchor(anchor, wasVisible)
  }

  const rememberClickAnchor = (anchor: MarkToolbarAnchor | null) => {
    clickAnchor =
      anchor && !Array.isArray(anchor) && 'nodeType' in anchor ? anchor : null
  }

  const showForMark = async (mark: Mark, click?: { clientX: number; clientY: number }) => {
    const wasVisible = state.visible
    state.markId = mark.markId
    state.activeStyle = mark.styleName
    resetNoteState()
    await restoreColorsForStyle(mark.styleName, mark.customColor)
    activeRange = null
    const anchor = media.getAnchor({
      markId: mark.markId,
      clientX: click?.clientX,
      clientY: click?.clientY,
    })
    rememberClickAnchor(anchor)
    await revealAtAnchor(anchor, wasVisible)
  }

  const isTouchSelection = () =>
    BrowserCapabilities.isSupportTouch() && !(isPointerDown && pointerDownType === 'mouse')

  const isSameRangeBoundary = (left: Range | null, right: Range | null) => {
    if (!left || !right) {
      return false
    }
    try {
      return (
        left.startContainer === right.startContainer &&
        left.startOffset === right.startOffset &&
        left.endContainer === right.endContainer &&
        left.endOffset === right.endOffset
      )
    } catch {
      return false
    }
  }

  const tryShowFromSelection = async (ignorePointerDown = false) => {
    if (isPointerDown && !ignorePointerDown) {
      return false
    }
    const range = media.getActiveRange()
    if (!range) {
      return false
    }
    if (ignorePointerDown) {
      anchorHasTouchHandles = true
    }
    await showForRange(range)
    return true
  }

  const scheduleShowFromSelection = (delay = POINTER_UP_SHOW_DELAY, ignorePointerDown = false) => {
    if (showTimer) {
      window.clearTimeout(showTimer)
    }
    showTimer = window.setTimeout(() => {
      void (async () => {
        const shown = await tryShowFromSelection(ignorePointerDown)
        if (!shown && !state.markId && !isStickyPanel()) {
          hide()
        }
      })()
      showTimer = null
    }, delay)
  }

  const onSelectionChange = async () => {
    syncContentGuards()
    const range = media.getActiveRange()
    const hasRange = !!range
    applySystemMenuDisabled(hasRange)
    if (isTouchSelection()) {
      if (!hasRange && state.visible && state.markId) {
        return
      }
      if (isStickyPanel()) {
        return
      }
      if (hasRange && state.visible && !state.markId && !isSameRangeBoundary(range, activeRange)) {
        hide()
      }
      scheduleShowFromSelection(TOUCH_SELECTION_SHOW_DELAY, true)
      return
    }
    if (hasRange && isPointerDown) {
      if (state.visible) {
        hide()
      }
      return
    }
    if (!hasRange) {
      if (state.visible && !state.markId && !isStickyPanel() && !clickedToolbar) {
        hide()
      }
      return
    }
    if (state.visible && isStickyPanel()) {
      return
    }
    if (state.visible && !state.markId && !isPointerDown) {
      await tryShowFromSelection()
    }
  }

  const clearToggleCloseMarkId = () => {
    toggleCloseMarkId = ''
    if (clearToggleCloseTimer) {
      window.clearTimeout(clearToggleCloseTimer)
      clearToggleCloseTimer = null
    }
  }

  const onPointerDown = async (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button === 2) {
      return
    }
    const target = e.target as Element | null
    if (isToolbarEventTarget(target)) {
      clickedToolbar = true
      dismissedOutsideToolbar = false
      if (!shouldPreserveToolbarDefault(target)) {
        e.preventDefault()
      }
      return
    }
    clickedToolbar = false
    isPointerDown = true
    pointerDownType = e.pointerType
    if (showTimer) {
      window.clearTimeout(showTimer)
      showTimer = null
    }
    if (clearToggleCloseTimer) {
      window.clearTimeout(clearToggleCloseTimer)
      clearToggleCloseTimer = null
    }
    toggleCloseMarkId = state.visible && state.markId ? state.markId : ''
    dismissedOutsideToolbar = state.visible
    if (state.visible) {
      hide()
    }
  }

  const onPointerUp = async (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button === 2) {
      return
    }
    if (suppressOutsideHide && !suppressOutsideHideTimer) {
      suppressOutsideHideTimer = window.setTimeout(() => {
        suppressOutsideHideTimer = null
        suppressOutsideHide = false
      }, 0)
    }
    const target = e.target as Element | null
    if (isToolbarEventTarget(target)) {
      return
    }
    isPointerDown = false
    pointerDownType = undefined
    if (clickedToolbar) {
      clickedToolbar = false
      return
    }
    anchorHasTouchHandles = e.pointerType === 'touch' || e.pointerType === 'pen'
    if (toggleCloseMarkId) {
      clearToggleCloseTimer = window.setTimeout(() => {
        toggleCloseMarkId = ''
        clearToggleCloseTimer = null
      }, 0)
    }
    scheduleShowFromSelection()
  }

  const onDocumentClick = async (e: MouseEvent, doc?: IDocument) => {
    const target = e.target as Element | null
    if (!target) {
      return
    }
    if (isToolbarEventTarget(target)) {
      clearSuppressOutsideHide()
      return
    }
    if (shouldIgnoreOutsideHide()) {
      return
    }
    if (dismissedOutsideToolbar) {
      dismissedOutsideToolbar = false
      return
    }

    const closingMarkId = toggleCloseMarkId
    clearToggleCloseMarkId()

    const marker = getMarker()
    const found = marker ? await marker.findMark(media.getFindMarkTarget(e, doc)) : undefined
    if (found) {
      const mark = await marker?.getMark(found.id)
      if (mark) {
        if (closingMarkId && mark.markId === closingMarkId) {
          return
        }
        await showForMark(mark, { clientX: e.clientX, clientY: e.clientY })
        return
      }
    }

    if (!media.getActiveRange()) {
      hide()
    }
  }

  const toClickEvent = (payload: unknown): Event | undefined => {
    if (payload instanceof Event) {
      return payload
    }
    if (
      payload &&
      typeof payload === 'object' &&
      'e' in payload &&
      (payload as { e: unknown }).e instanceof Event
    ) {
      return (payload as { e: Event }).e
    }
    return undefined
  }

  const onReaderClick = (payload?: unknown) => {
    if (!state.visible) {
      return
    }
    const event = toClickEvent(payload)
    const target = event?.target
    if (isToolbarEventTarget(target)) {
      clearSuppressOutsideHide()
      return
    }
    if (shouldIgnoreOutsideHide()) {
      return
    }
    hide()
  }

  const resolveToolbarStyle = (): MarkStyleName => state.activeStyle || lastStyle || 'mark_pen'

  const bindCreatedMark = (mark: Mark) => {
    state.markId = mark.markId
    state.activeStyle = mark.styleName
    activeRange = null
    const anchor = media.getAnchor({ markId: mark.markId })
    rememberClickAnchor(anchor)
  }

  const drawline = async (styleName: MarkStyleName, customColor?: string) => {
    const marker = getMarker()
    if (!marker) {
      return
    }
    const previousStyle = state.activeStyle
    lastStyle = styleName
    state.activeStyle = styleName

    if (customColor) {
      state.activeColor = normalizeMarkColor(customColor)
      state.defaultColor = styleDefaultColor(styleName)
      await refreshQuickColors(styleName, {
        currentColor: state.activeColor,
        customColor,
      })
    } else if (styleName !== previousStyle || !state.activeColor) {
      await restoreColorsForStyle(styleName)
    } else {
      state.defaultColor = styleDefaultColor(styleName)
      await refreshQuickColors(styleName, { currentColor: state.activeColor })
    }

    const color = normalizeMarkColor(
      customColor || state.activeColor || styleDefaultColor(styleName),
    )
    state.activeColor = color
    await persistColorChoice(styleName, color)

    if (state.markId) {
      const mark = await marker.getMark(state.markId)
      if (!mark) {
        return
      }
      mark.styleName = styleName
      mark.customColor = color
      await marker.updateMark(mark.markId, mark)
      return
    }

    const range = activeRange ?? media.getActiveRange()
    if (!range) {
      return
    }
    const mark = await marker.createMark({
      type: 'drawline',
      text: media.getSelectionText(range),
      target: range,
      styleName,
      customColor: color,
    })
    if (mark) {
      hide(true)
    }
  }

  const createDrawlineFromSelection = async (): Promise<Mark | null> => {
    const marker = getMarker()
    const range = activeRange ?? media.getActiveRange()
    if (!marker || !range) {
      return null
    }
    const styleName = resolveToolbarStyle()
    lastStyle = styleName
    state.activeStyle = styleName
    const color = normalizeMarkColor(state.activeColor || styleDefaultColor(styleName))
    state.activeColor = color
    await persistColorChoice(styleName, color)
    const mark = await marker.createMark({
      type: 'drawline',
      text: media.getSelectionText(range),
      target: range,
      styleName,
      customColor: color,
    })
    if (!mark) {
      return null
    }
    bindCreatedMark(mark)
    return mark
  }

  const removeMark = async () => {
    const marker = getMarker()
    if (!marker || !state.markId) {
      return
    }
    await marker.deleteMark(state.markId)
    hide(true)
  }

  const openNotesList = async (): Promise<string | null> => {
    if (!state.markId) {
      const mark = await createDrawlineFromSelection()
      if (!mark) {
        return null
      }
    }
    return state.markId || null
  }

  const openTranslate = async (): Promise<boolean> => {
    const text = (await getSelectionText()).trim()
    if (!text) {
      options.reader.notifier?.info(
        options.t('reader.noTextToTranslate', 'There is no text to translate.'),
      )
      return false
    }
    state.translateSourceText = text
    const range = activeRange ?? media.getActiveRange()
    const existing = state.markId ? await getMarker()?.getMark(state.markId) : undefined
    state.translateAnchor =
      (await options.getTranslateMarker?.()?.describeSelection(range, text, existing)) ?? null
    state.panelMode = 'translate'
    return true
  }

  const backFromTranslate = async () => {
    state.panelMode = 'toolbar'
    state.translateSourceText = ''
    state.translateAnchor = null
  }

  const speakFromHere = async (): Promise<boolean> => {
    const range = activeRange ?? media.getActiveRange()
    const renderer = options.reader.getRenderer()
    const docs = renderer?.getLoadedDocuments?.() ?? renderer?.getDocuments?.() ?? []
    const ownerDocument = range?.startContainer.ownerDocument
    const doc = docs.find((item) => item.getContentContainer()?.ownerDocument === ownerDocument)
      ?? renderer?.getFirstVisibleDocument?.()
    if (!doc) {
      return false
    }
    const root = doc.getContentContainer()
    const scope = options.getTtsTextScope?.() ?? {}
    const offset = range && root
      ? media.textOffsetInScope?.(root, range.startContainer, range.startOffset, scope) ?? 0
      : 0
    hide()
    options.onSpeakFromHere?.(new SpeechLocation(doc.url, offset))
    return true
  }

  const resolvePositionMarkId = async (text: string): Promise<string> => {
    if (state.markId) {
      return state.markId
    }
    const range = activeRange ?? media.getActiveRange()
    const id = await getMarker()?.resolveSelectionMarkId(range, text)
    return id?.trim() ?? ''
  }

  const openExplain = async (): Promise<boolean> => {
    const text = (await getSelectionText()).trim()
    if (!text) {
      options.reader.notifier?.info(
        options.t('reader.noTextToAskAi', 'There is no text to ask AI.'),
      )
      return false
    }
    const collected = await collectExplainContext({
      reader: options.reader,
      passage: text,
      range: activeRange ?? media.getActiveRange(),
      untitledTitle: options.t('reader.untitledDocument', 'Untitled'),
    })
    state.explainSourceText = text
    state.explainBook = collected.book
    state.explainCitation = collected.citation ?? null
    state.explainSimpleId = getSimpleId(options.reader)
    state.explainMarkId = await resolvePositionMarkId(text)
    state.panelMode = 'explain'
    return true
  }

  const backFromExplain = async () => {
    state.panelMode = 'toolbar'
    state.explainSourceText = ''
    state.explainBook = null
    state.explainCitation = null
    state.explainSimpleId = ''
    state.explainMarkId = ''
  }

  const openLookup = async (): Promise<boolean> => {
    const text = (await getSelectionText()).trim()
    if (!text) {
      options.reader.notifier?.info(
        options.t('reader.noTextToAskAi', 'There is no text to ask AI.'),
      )
      return false
    }
    const collected = await collectExplainContext({
      reader: options.reader,
      passage: text,
      range: activeRange ?? media.getActiveRange(),
      untitledTitle: options.t('reader.untitledDocument', 'Untitled'),
    })
    state.lookupSourceText = text
    state.lookupBook = collected.book
    state.lookupCitation = collected.citation ?? null
    state.lookupSimpleId = getSimpleId(options.reader)
    state.lookupMarkId = await resolvePositionMarkId(text)
    state.panelMode = 'lookup'
    return true
  }

  const backFromLookup = async () => {
    state.panelMode = 'toolbar'
    state.lookupSourceText = ''
    state.lookupBook = null
    state.lookupCitation = null
    state.lookupSimpleId = ''
    state.lookupMarkId = ''
  }

  const openLookupDeeper = (prompt: string) => {
    const citation = state.lookupCitation ?? undefined
    hide()
    options.onOpenAi?.({
      text: prompt,
      citation,
      displayInput: options.t('reader.lookupWordDeeper', 'Learn more'),
      autoSend: true,
      deeperKind: 'lookup',
    })
  }

  const openExplainDeeper = (prompt: string) => {
    const citation = state.explainCitation ?? undefined
    hide()
    options.onOpenAi?.({
      text: prompt,
      citation,
      displayInput: options.t('reader.explainPassageDeeper', 'Learn more'),
      autoSend: true,
      deeperKind: 'explain',
    })
  }

  const openAi = async (): Promise<boolean> => {
    const text = (await getSelectionText()).trim()
    if (!text) {
      options.reader.notifier?.info(
        options.t('reader.noTextToAskAi', 'There is no text to ask AI.'),
      )
      return false
    }
    const context = options.reader.context
    const renderer = options.reader.getRenderer()
    const doc = renderer && 'getFirstVisibleDocument' in renderer
      ? renderer.getFirstVisibleDocument?.()
      : undefined
    const currentPage =
      renderer && 'currentPage' in renderer
        ? Number((renderer as { currentPage?: number }).currentPage)
        : undefined
    const range = activeRange ?? media.getActiveRange()
    const contentRoot =
      doc && typeof (doc as { getContentContainer?: () => Element | null }).getContentContainer === 'function'
        ? (doc as { getContentContainer: () => Element | null }).getContentContainer()
        : undefined
    const pageNumber = Number.isFinite(currentPage) ? currentPage : undefined
    const nav = await resolveSelectionNav({
      reader: options.reader,
      range,
      url: doc?.url,
      pageNumber,
    })
    const draft = {
      citation: createSelectionCitation({
        simpleId: getSimpleId(options.reader),
        resourceTitle: context?.getTitle?.() || options.t('reader.untitledDocument', 'Untitled'),
        url: doc?.url,
        selectedText: text,
        pageNumber,
        fileIndex: await resolveSelectionFileIndex(options.reader, doc?.url),
        navPointTitle: nav.navTitle,
        navUrl: nav.navUrl,
        ...resolveSelectionOffsets(range, contentRoot),
      }),
    }
    // Dismiss the toolbar history layer before opening AI so the panel stays.
    hide(true)
    options.onOpenAi?.(draft)
    return true
  }

  const openColorsPanel = async () => {
    state.panelMode = 'colors'
  }

  const backFromColors = async () => {
    state.panelMode = 'toolbar'
  }

  const openSettingsPanel = () => {
    state.panelMode = 'settings'
  }

  const backFromSettings = () => {
    state.panelMode = 'toolbar'
  }

  const closePanel = () => {
    hide()
  }

  const setColor = async (color: string) => {
    const style = resolveToolbarStyle()
    const normalized = normalizeMarkColor(color)
    state.activeColor = normalized
    await persistColorChoice(style, normalized)
    await drawline(style, normalized)
  }

  const pickMoreColor = async (color: string) => {
    const style = resolveToolbarStyle()
    const normalized = normalizeMarkColor(color)
    state.defaultColor = styleDefaultColor(style)
    state.activeColor = normalized
    state.panelMode = 'toolbar'
    await persistColorChoice(style, normalized)
    await drawline(style, normalized)
  }

  const onToolbarPointerDown = (e: Event) => {
    clickedToolbar = true
    armSuppressOutsideHide()
    if (!shouldPreserveToolbarDefault(e.target)) {
      e.preventDefault()
    }
  }

  const getSelectionText = async () => {
    const range = activeRange ?? media.getActiveRange()
    if (range) {
      return media.getSelectionText(range)
    }
    if (state.markId) {
      const mark = await getMarker()?.getMark(state.markId)
      return (mark?.text ?? '').trim()
    }
    return ''
  }

  const readShareSource = async () => {
    const sourceText = (await getSelectionText()).trim()
    const bookTitle = options.reader.context?.getTitle?.()?.trim() || ''
    return { sourceText, bookTitle }
  }

  let isCopying = false
  const copyText = async () => {
    if (isCopying) {
      return
    }
    isCopying = true
    try {
      const text = await getSelectionText()
      if (!text) {
        return
      }
      const ok = await copyToClipboard(text, media.getHostDocument() ?? document)
      if (ok) {
        options.reader.notifier?.info(options.t('reader.copySuccess', 'Copied to clipboard'))
        hide(true)
      }
    } finally {
      isCopying = false
    }
  }

  const shouldHandleCopy = (range: Range | null) =>
    !!(range && media.isSelectionInContent(range)) || !!state.markId

  const onCtrlWithCKeyCopy = async (e?: Event) => {
    if (e && shouldDeferNativeCopy(e.target)) {
      return
    }
    const range = activeRange ?? media.getActiveRange()
    if (!shouldHandleCopy(range)) {
      return
    }
    if (e instanceof KeyboardEvent) {
      e.preventDefault()
      e.stopPropagation()
    }
    await copyText()
  }

  const onCopyKeyDown = (e: KeyboardEvent) => {
    if (shouldDeferNativeCopy(e.target)) {
      return
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) {
      return
    }
    if (e.key !== 'c' && e.key !== 'C' && e.code !== 'KeyC') {
      return
    }
    const range = activeRange ?? media.getActiveRange()
    if (!shouldHandleCopy(range)) {
      return
    }
    e.preventDefault()
    e.stopPropagation()
    void copyText()
  }

  const repositionIfVisible = (reuseAnchor = false) => {
    if (!state.visible || !toolbarEl.value) {
      return
    }
    if (state.panelMode === 'settings') {
      const pos = applyCenteredPosition()
      return pos === false ? undefined : pos
    }
    const anchor = clickAnchor?.isConnected
      ? clickAnchor
      : (media.getAnchor({
          range: activeRange,
          markId: state.markId || undefined,
        }) ?? activeRange)
    if (!anchor) {
      return
    }
    const pos = applyPosition(anchor, reuseAnchor)
    return pos === false ? undefined : pos
  }

  void restoreColorsForStyle(lastStyle)

  const hostDoc = media.getHostDocument()
  hostDoc?.addEventListener('keydown', onCopyKeyDown, true)

  const handleSelectionChange = () => {
    void onSelectionChange()
  }
  const handleDocumentClick = (...args: Parameters<typeof onDocumentClick>) => {
    void onDocumentClick(...args)
  }
  const handleReaderClick = (...args: Parameters<typeof onReaderClick>) => {
    onReaderClick(...args)
  }
  const handlePointerDown = (...args: Parameters<typeof onPointerDown>) => {
    void onPointerDown(...args)
  }
  const handlePointerUp = (...args: Parameters<typeof onPointerUp>) => {
    void onPointerUp(...args)
  }
  const handleCtrlWithCKeyCopy = (...args: Parameters<typeof onCtrlWithCKeyCopy>) => {
    void onCtrlWithCKeyCopy(...args)
  }
  const handleDocumentKeyDown = (e: Event) => {
    if (e instanceof KeyboardEvent) {
      onCopyKeyDown(e)
    }
  }

  const handleContentGuardSync = () => {
    syncContentGuards()
  }

  options.reader.events.on(EventNames.DocumentSelectionChange, handleSelectionChange)
  options.reader.events.on(EventNames.DocumentClick, handleDocumentClick)
  options.reader.events.on(EventNames.ReaderClick, handleReaderClick)
  options.reader.events.on(EventNames.Pointerdown, handlePointerDown)
  options.reader.events.on(EventNames.Pointerup, handlePointerUp)
  options.reader.events.on(EventNames.Pointercancel, handlePointerUp)
  options.reader.events.on(EventNames.CtrlWithCKeyCopy, handleCtrlWithCKeyCopy)
  options.reader.events.on(EventNames.DocumentKeyDown, handleDocumentKeyDown)
  options.reader.events.on(EventNames.LayoutChange, repositionIfVisible)
  options.reader.events.on(EventNames.DocumentSizeChange, repositionIfVisible)
  options.reader.events.on(EventNames.RendererContainerSizeChange, repositionIfVisible)
  options.reader.events.on(EventNames.PageChange, repositionIfVisible)
  options.reader.events.on(EventNames.PageChange, handleContentGuardSync)
  options.reader.events.on(EventNames.LayoutChange, handleContentGuardSync)
  syncContentGuards()

  onBeforeUnmount(() => {
    if (showTimer) {
      window.clearTimeout(showTimer)
    }
    if (clearToggleCloseTimer) {
      window.clearTimeout(clearToggleCloseTimer)
    }
    clearSuppressOutsideHide()
    releaseContentGuards()
    applySystemMenuDisabled(false)
    hostDoc?.removeEventListener('keydown', onCopyKeyDown, true)
    options.reader.events.off(EventNames.DocumentSelectionChange, handleSelectionChange)
    options.reader.events.off(EventNames.DocumentClick, handleDocumentClick)
    options.reader.events.off(EventNames.ReaderClick, handleReaderClick)
    options.reader.events.off(EventNames.Pointerdown, handlePointerDown)
    options.reader.events.off(EventNames.Pointerup, handlePointerUp)
    options.reader.events.off(EventNames.Pointercancel, handlePointerUp)
    options.reader.events.off(EventNames.CtrlWithCKeyCopy, handleCtrlWithCKeyCopy)
    options.reader.events.off(EventNames.DocumentKeyDown, handleDocumentKeyDown)
    options.reader.events.off(EventNames.LayoutChange, repositionIfVisible)
    options.reader.events.off(EventNames.DocumentSizeChange, repositionIfVisible)
    options.reader.events.off(EventNames.RendererContainerSizeChange, repositionIfVisible)
    options.reader.events.off(EventNames.PageChange, repositionIfVisible)
    options.reader.events.off(EventNames.PageChange, handleContentGuardSync)
    options.reader.events.off(EventNames.LayoutChange, handleContentGuardSync)
  })

  return {
    state,
    toolbarEl,
    hide,
    drawline,
    removeMark,
    setColor,
    pickMoreColor,
    openColorsPanel,
    backFromColors,
    openSettingsPanel,
    backFromSettings,
    onToolbarPointerDown,
    labels: {
      markPen: () => options.t('reader.toolbarMarkPen', 'Highlighter'),
      wavy: () => options.t('reader.toolbarWavyLine', 'Wavy underline'),
      underline: () => options.t('reader.toolbarUnderline', 'Underline'),
      delete: () => options.t('reader.toolbarDelete', 'Delete'),
      copy: () => options.t('reader.toolbarCopy', 'Copy'),
      copyDesc: () => options.t('reader.toolbarCopyDesc', 'Copy text'),
      defaultColor: () => options.t('reader.toolbarDefaultColor', 'Default color'),
      moreColors: () => options.t('reader.toolbarMoreColors', 'More colors'),
      note: () => options.t('reader.markNote', 'Note'),
      translate: () => options.t('reader.translate', 'Translate'),
      askAi: () => options.t('reader.askAi', 'Ask AI'),
      ttsFromHere: () => options.t('reader.ttsFromHere', 'Read from here'),
      explainPassage: () => options.t('reader.explainPassage', 'Explain this passage'),
      lookupWord: () => options.t('reader.lookupWord', 'Look up'),
    },
    copyText,
    readShareSource,
    openNotesList,
    openTranslate,
    backFromTranslate,
    openAi,
    openExplain,
    backFromExplain,
    openExplainDeeper,
    openLookup,
    backFromLookup,
    openLookupDeeper,
    speakFromHere,
    readReadingFont: () => media.getReadingFont?.() ?? Promise.resolve(null),
    closePanel,
    repositionIfVisible,
  }
}
