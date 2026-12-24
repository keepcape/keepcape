import type { Reader } from '@foxycape/core/kernal'
import { EventNames } from '@foxycape/core/kernal'
import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { isTouchUi } from '../touchUi'
import type { FlipAvailability } from '@/reader-api/interaction/formatChrome'

type MousePayload = MouseEvent | { e: Event; reader?: Reader } | Event

const EDGE_DIVIDE = 5
const HIDE_DELAY_MS = 100

const isMouseLikeEvent = (value: unknown): value is MouseEvent => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const event = value as { clientX?: unknown; target?: unknown }
  return typeof event.clientX === 'number' && 'target' in event
}

const toMouseEvent = (payload: MousePayload): MouseEvent | undefined => {
  // Iframe MouseEvent is another realm; instanceof MouseEvent is always false.
  if (isMouseLikeEvent(payload)) {
    return payload
  }
  if (payload && typeof payload === 'object' && 'e' in payload && isMouseLikeEvent(payload.e)) {
    return payload.e
  }
  return undefined
}

const isFromIframe = (event: MouseEvent) => !!event.view?.frameElement

const CHROME_POINTER_SELECTOR = [
  '[data-id="reader-compact-menus"]',
  '[data-id="reader-compact-rail"]',
  '[data-id="reader-float-menu"]',
  '[data-id="tts-toolbar"]',
].join(',')

export const canUseHoverFlipButtons = (input: {
  isTouchUi?: boolean
  isCompact: boolean
  canHover: boolean
}) => {
  const touchUi = input.isTouchUi ?? isTouchUi()
  return !touchUi && !input.isCompact && input.canHover
}

const isChromePointerTarget = (event: MouseEvent) => {
  const target = event.target
  if (!(target instanceof Element)) {
    return false
  }
  return !!target.closest(CHROME_POINTER_SELECTOR)
}

const isTouchDerivedMouse = (event: MouseEvent) => {
  if ('pointerType' in event && (event as PointerEvent).pointerType === 'touch') {
    return true
  }
  const capabilities = (event as MouseEvent & {
    sourceCapabilities?: { firesTouchEvents?: boolean }
  }).sourceCapabilities
  return capabilities?.firesTouchEvents === true
}

const disabledFlip = (): FlipAvailability => ({
  previous: false,
  next: false,
  rtl: false,
  enabled: false,
})

export const useFlipPageButtons = (options: {
  getReader: () => Reader | null | undefined
  hostEl: Ref<HTMLElement | null>
  canHover: Ref<boolean>
  isCompact: Ref<boolean>
  readFlipState?: (reader: Reader) => Promise<FlipAvailability>
}) => {
  const enabled = ref(false)
  const isRtl = ref(false)
  const showPrevious = ref(false)
  const showNext = ref(false)
  const canPrevious = ref(false)
  const canNext = ref(false)
  let hideTimer: ReturnType<typeof setTimeout> | undefined
  let isMouseOver = false
  let unbindReader: (() => void) | undefined

  const clearHideTimer = () => {
    if (hideTimer) {
      clearTimeout(hideTimer)
      hideTimer = undefined
    }
  }

  const hideButtons = () => {
    showPrevious.value = false
    showNext.value = false
  }

  const setSideVisible = (previousVisible: boolean, nextVisible: boolean) => {
    if (!enabled.value) {
      hideButtons()
      return
    }
    showPrevious.value = previousVisible
    showNext.value = nextVisible
  }

  const applyFlipState = async () => {
    const reader = options.getReader()
    if (!reader || !options.readFlipState) {
      canPrevious.value = false
      canNext.value = false
      isRtl.value = false
      return disabledFlip()
    }
    const state = await options.readFlipState(reader)
    canPrevious.value = state.previous
    canNext.value = state.next
    isRtl.value = state.rtl
    return state
  }

  const allowHoverChrome = () =>
    canUseHoverFlipButtons({
      isCompact: options.isCompact.value,
      canHover: options.canHover.value,
    })

  const refreshEnabled = () => {
    const reader = options.getReader()
    void applyFlipState().then((state) => {
      const nextEnabled = allowHoverChrome() && !!reader && state.enabled
      enabled.value = nextEnabled
      if (!nextEnabled) {
        hideButtons()
      }
    })
  }

  const resolveViewportHost = () => options.hostEl.value

  const updateFromMouse = (event: MouseEvent, fromDocumentIframe = false) => {
    if (!enabled.value || isTouchDerivedMouse(event) || isChromePointerTarget(event)) {
      hideButtons()
      return
    }
    const host = resolveViewportHost()
    if (!host) {
      return
    }
    const hostRect = host.getBoundingClientRect()
    let clientX = event.clientX
    if (fromDocumentIframe) {
      const frame =
        event.view?.frameElement ??
        (event.target as Element | null)?.ownerDocument?.defaultView?.frameElement
      if (frame) {
        clientX += frame.getBoundingClientRect().left
      }
    }
    const mouseX = clientX - hostRect.left
    const width = host.clientWidth
    if (width <= 0) {
      return
    }
    const leftEdge = width / EDGE_DIVIDE
    const rightEdge = (width / EDGE_DIVIDE) * (EDGE_DIVIDE - 1)
    if (mouseX > leftEdge && mouseX < rightEdge) {
      setSideVisible(false, false)
      return
    }
    const rtl = isRtl.value
    if (mouseX <= leftEdge) {
      setSideVisible(!rtl, rtl)
      return
    }
    setSideVisible(rtl, !rtl)
  }

  const onHostMouseMove = (event: MouseEvent) => {
    clearHideTimer()
    isMouseOver = true
    updateFromMouse(event, false)
  }

  const onHostMouseEnter = () => {
    isMouseOver = true
    clearHideTimer()
  }

  const onHostMouseLeave = () => {
    isMouseOver = false
    clearHideTimer()
    hideTimer = setTimeout(() => {
      hideButtons()
    }, HIDE_DELAY_MS)
  }

  const onDocumentMouseMove = (payload: MousePayload) => {
    const event = toMouseEvent(payload)
    if (!event) {
      return
    }
    clearHideTimer()
    isMouseOver = true
    updateFromMouse(event, isFromIframe(event))
  }

  const onDocumentMouseEnter = () => {
    isMouseOver = true
    clearHideTimer()
  }

  const onDocumentMouseLeave = () => {
    isMouseOver = false
    clearHideTimer()
    hideTimer = setTimeout(() => {
      hideButtons()
    }, HIDE_DELAY_MS)
  }

  const bindHost = (host: HTMLElement | null) => {
    host?.removeEventListener('mousemove', onHostMouseMove)
    host?.removeEventListener('mouseenter', onHostMouseEnter)
    host?.removeEventListener('mouseleave', onHostMouseLeave)
    if (!host || !allowHoverChrome()) {
      return
    }
    host.addEventListener('mousemove', onHostMouseMove)
    host.addEventListener('mouseenter', onHostMouseEnter)
    host.addEventListener('mouseleave', onHostMouseLeave)
  }

  const bindReader = (reader: Reader | null | undefined) => {
    unbindReader?.()
    unbindReader = undefined
    if (!reader?.events) {
      return
    }
    const onProgress = () => {
      void applyFlipState()
    }
    const onLayout = () => {
      refreshEnabled()
      bindHost(options.hostEl.value)
    }
    reader.events.on(EventNames.ProgressChange, onProgress)
    reader.events.on(EventNames.PageChange, onProgress)
    reader.events.on(EventNames.LayoutChange, onLayout)
    reader.events.on(EventNames.RendererLoad, onLayout)
    if (allowHoverChrome()) {
      reader.events.on(EventNames.DocumentMouseMove, onDocumentMouseMove)
      reader.events.on(EventNames.DocumentMouseEnter, onDocumentMouseEnter)
      reader.events.on(EventNames.DocumentMouseLeave, onDocumentMouseLeave)
    }
    unbindReader = () => {
      reader.events.off(EventNames.ProgressChange, onProgress)
      reader.events.off(EventNames.PageChange, onProgress)
      reader.events.off(EventNames.LayoutChange, onLayout)
      reader.events.off(EventNames.RendererLoad, onLayout)
      reader.events.off(EventNames.DocumentMouseMove, onDocumentMouseMove)
      reader.events.off(EventNames.DocumentMouseEnter, onDocumentMouseEnter)
      reader.events.off(EventNames.DocumentMouseLeave, onDocumentMouseLeave)
    }
  }

  watch(
    () => options.hostEl.value,
    (host, previous) => {
      if (previous) {
        previous.removeEventListener('mousemove', onHostMouseMove)
        previous.removeEventListener('mouseenter', onHostMouseEnter)
        previous.removeEventListener('mouseleave', onHostMouseLeave)
      }
      bindHost(host)
    },
    { immediate: true },
  )

  watch(
    () => [options.getReader(), options.isCompact.value, options.canHover.value] as const,
    ([reader]) => {
      bindReader(reader)
      refreshEnabled()
      bindHost(options.hostEl.value)
    },
    { immediate: true },
  )

  onBeforeUnmount(() => {
    clearHideTimer()
    unbindReader?.()
    const host = options.hostEl.value
    host?.removeEventListener('mousemove', onHostMouseMove)
    host?.removeEventListener('mouseenter', onHostMouseEnter)
    host?.removeEventListener('mouseleave', onHostMouseLeave)
    void isMouseOver
  })

  return {
    enabled,
    isRtl,
    showPrevious,
    showNext,
    canPrevious,
    canNext,
    refreshEnabled,
  }
}
