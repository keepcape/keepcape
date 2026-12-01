import { computed, nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { createRafMove } from '@/components/ui/panel-resizer/rafPointerMove'
import { SWIPE_AXIS_LOCK_PX, shouldCommitSwipe } from '@/gestures/swipeCommit'

export const AI_SHEET_SWIPE_MS = 280

export type AiSheetDrag = {
  offset: number
  animating: boolean
}

type GestureAxis = 'undecided' | 'horizontal' | 'vertical'
type GestureMode = 'pending' | 'dismiss' | 'history-open' | 'history-close'

type SwipeSession = {
  pointerId: number
  mode: GestureMode
  startX: number
  startY: number
  lastX: number
  startProgress: number
  startSheet: number
  startTime: number
  axis: GestureAxis
  isRtl: boolean
  isFollowing: boolean
  width: number
}

const BLOCKED_TARGET = 'input, textarea, select'

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

const isTouchPointer = (event: PointerEvent) =>
  event.pointerType === 'touch' || event.pointerType === 'pen'

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

const readPoint = (event: TouchEvent) => {
  const touch = event.touches[0] ?? event.changedTouches[0]
  return { x: touch?.clientX ?? 0, y: touch?.clientY ?? 0 }
}

/** Positive travel is toward back: right in LTR, left in RTL. */
const backTravelOf = (deltaX: number, isRtl: boolean) => deltaX * (isRtl ? -1 : 1)

const historyTransform = (progress: number, isRtl: boolean) => {
  const hidden = (1 - clamp(progress, 0, 1)) * 100
  return `translate3d(${isRtl ? -hidden : hidden}%, 0, 0)`
}

export const useAiSheetSwipe = (options: {
  panelRef: Ref<HTMLElement | null>
  enabled: Ref<boolean>
  isBlocked: Ref<boolean>
  isHistoryOpen: Ref<boolean>
  onOpenHistory: () => void
  onCloseHistory: () => void
  onDismissSheet: () => void
  onSheetOffset: (offset: number, animating: boolean) => void
}) => {
  const isRtl = ref(false)
  const isDragging = ref(false)
  const isAnimating = ref(false)
  const historyVisible = ref(false)
  const progress = ref(0)
  const sheetOffset = ref(0)
  const suppressClick = ref(false)

  let session: SwipeSession | null = null
  let animToken = 0
  let sheetAnimToken = 0
  let animTimer = 0
  let sheetTimer = 0
  let suppressClickTimer = 0
  let flushHistoryFrame = false
  let flushSheetFrame = false
  let isDismissing = false

  const syncRtl = () => {
    const panel = options.panelRef.value
    isRtl.value = !!panel && getComputedStyle(panel).direction === 'rtl'
  }

  const readWidth = () => {
    const width = options.panelRef.value?.clientWidth ?? 0
    return width > 0 ? width : window.innerWidth
  }

  const readHistoryProgress = () => {
    const layer = options.panelRef.value?.querySelector<HTMLElement>('[data-ai-chat-history-layer]')
    if (!layer) {
      return progress.value
    }
    const transform = getComputedStyle(layer).transform
    if (!transform || transform === 'none') {
      return progress.value
    }
    const width = layer.offsetWidth || readWidth()
    if (width <= 0) {
      return progress.value
    }
    const dx = new DOMMatrixReadOnly(transform).m41
    const ratio = isRtl.value ? -dx / width : dx / width
    return clamp(1 - ratio, 0, 1)
  }

  const readSheetOffset = () => {
    const sheet = options.panelRef.value?.closest<HTMLElement>('[data-id="workspace-ai-sheet"]')
    if (!sheet) {
      return sheetOffset.value
    }
    const transform = getComputedStyle(sheet).transform
    if (!transform || transform === 'none') {
      return 0
    }
    return new DOMMatrixReadOnly(transform).m41
  }

  const publishSheet = (offset: number, animating: boolean) => {
    sheetOffset.value = offset
    options.onSheetOffset(offset, animating)
  }

  const progressMove = createRafMove((value: number) => {
    progress.value = value
  })

  const sheetMove = createRafMove((value: number) => {
    publishSheet(value, false)
  })

  const clearAnimTimer = () => {
    if (!animTimer) {
      return
    }
    window.clearTimeout(animTimer)
    animTimer = 0
  }

  const clearSheetTimer = () => {
    if (!sheetTimer) {
      return
    }
    window.clearTimeout(sheetTimer)
    sheetTimer = 0
  }

  const clearSuppressClickTimer = () => {
    if (!suppressClickTimer) {
      return
    }
    window.clearTimeout(suppressClickTimer)
    suppressClickTimer = 0
  }

  const releaseSuppressClick = () => {
    clearSuppressClickTimer()
    if (!suppressClick.value) {
      return
    }
    // The synthetic click is dispatched before the next task. preventDefault()
    // on touchmove often cancels it, so the latch must not wait forever.
    suppressClickTimer = window.setTimeout(() => {
      suppressClickTimer = 0
      suppressClick.value = false
    }, 0)
  }

  const hideHistoryIfClosed = () => {
    if (!options.isHistoryOpen.value && !session) {
      historyVisible.value = false
      progress.value = 0
    }
    isAnimating.value = false
  }

  const animateHistoryTo = (next: number, done?: () => void) => {
    const token = ++animToken
    progressMove.cancel()
    clearAnimTimer()
    if (prefersReducedMotion() || progress.value === next) {
      progress.value = next
      isAnimating.value = false
      if (token === animToken) {
        done?.()
      }
      return
    }
    isAnimating.value = true
    const run = () => {
      if (token !== animToken) {
        return
      }
      progress.value = next
      animTimer = window.setTimeout(() => {
        animTimer = 0
        if (token !== animToken) {
          return
        }
        isAnimating.value = false
        done?.()
      }, AI_SHEET_SWIPE_MS + 40)
    }
    // After a drag, transition was none. Let that paint before the target moves.
    if (flushHistoryFrame) {
      flushHistoryFrame = false
      void nextTick(() => {
        requestAnimationFrame(run)
      })
      return
    }
    run()
  }

  const animateSheetTo = (next: number, done?: () => void) => {
    const token = ++sheetAnimToken
    sheetMove.cancel()
    clearSheetTimer()
    if (prefersReducedMotion() || sheetOffset.value === next) {
      publishSheet(next, false)
      if (token === sheetAnimToken) {
        done?.()
      }
      return
    }
    const run = () => {
      if (token !== sheetAnimToken) {
        return
      }
      publishSheet(next, true)
      sheetTimer = window.setTimeout(() => {
        sheetTimer = 0
        if (token !== sheetAnimToken) {
          return
        }
        if (next === 0) {
          publishSheet(0, false)
        }
        done?.()
      }, AI_SHEET_SWIPE_MS + 40)
    }
    if (flushSheetFrame) {
      flushSheetFrame = false
      publishSheet(sheetOffset.value, true)
      void nextTick(() => {
        requestAnimationFrame(run)
      })
      return
    }
    run()
  }

  const revealHistory = async () => {
    historyVisible.value = true
    if (progress.value > 0 || prefersReducedMotion()) {
      animateHistoryTo(1)
      return
    }
    await nextTick()
    requestAnimationFrame(() => {
      if (!options.isHistoryOpen.value) {
        hideHistoryIfClosed()
        return
      }
      if (session) {
        return
      }
      animateHistoryTo(1)
    })
  }

  const dismissHistory = () => {
    if (session) {
      return
    }
    if (progress.value <= 0 || prefersReducedMotion() || !options.enabled.value) {
      hideHistoryIfClosed()
      return
    }
    animateHistoryTo(0, hideHistoryIfClosed)
  }

  const detachWindowListeners = () => {
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerCancel)
    window.removeEventListener('touchmove', onTouchMove)
    window.removeEventListener('touchend', onTouchEnd)
    window.removeEventListener('touchcancel', onTouchEnd)
  }

  const resetSession = () => {
    session = null
    isDragging.value = false
    detachWindowListeners()
  }

  const blockedTarget = (target: EventTarget | null) => {
    const el = target instanceof Element ? target : null
    return !!el?.closest(BLOCKED_TARGET)
  }

  const overlayBlocksSwipe = () => {
    if (options.isBlocked.value) {
      return true
    }
    return !!options.panelRef.value?.querySelector('[role="dialog"]')
  }

  const beginSession = (event: PointerEvent) => {
    syncRtl()
    const width = readWidth()
    session = {
      pointerId: event.pointerId,
      mode: historyVisible.value ? 'history-close' : 'pending',
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      startProgress: progress.value,
      startSheet: sheetOffset.value,
      startTime: performance.now(),
      axis: 'undecided',
      isRtl: isRtl.value,
      isFollowing: false,
      width,
    }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('touchend', onTouchEnd)
    window.addEventListener('touchcancel', onTouchEnd)
  }

  const applyMove = (clientX: number, clientY: number) => {
    if (!session) {
      return false
    }
    const deltaX = clientX - session.startX
    const deltaY = clientY - session.startY
    if (session.axis === 'undecided') {
      if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) < SWIPE_AXIS_LOCK_PX) {
        return false
      }
      session.axis = Math.abs(deltaX) >= Math.abs(deltaY) ? 'horizontal' : 'vertical'
    }
    if (session.axis !== 'horizontal') {
      return false
    }

    const backDelta = backTravelOf(deltaX, session.isRtl)
    session.lastX = clientX
    if (session.mode === 'pending') {
      session.mode = backDelta >= 0 ? 'dismiss' : 'history-open'
    }

    if (!session.isFollowing) {
      const shouldFollow = session.mode === 'history-open' ? backDelta < 0 : backDelta > 0
      if (!shouldFollow) {
        if (session.mode === 'history-close') {
          return true
        }
        resetSession()
        return false
      }
      animToken += 1
      clearAnimTimer()
      isAnimating.value = false
      if (session.mode === 'history-close') {
        const visual = readHistoryProgress()
        progress.value = visual
        session.startProgress = visual
      }
      if (session.mode === 'dismiss') {
        sheetAnimToken += 1
        clearSheetTimer()
        const visual = readSheetOffset()
        session.startSheet = visual
        publishSheet(visual, false)
      }
      session.isFollowing = true
      isDragging.value = true
      suppressClick.value = true
      if (session.mode === 'history-open') {
        historyVisible.value = true
        progress.value = 0
        session.startProgress = 0
      }
    }

    const width = Math.max(1, session.width)
    if (session.mode === 'dismiss') {
      const base = session.isRtl ? -session.startSheet : session.startSheet
      const distance = clamp(base + backDelta, 0, width)
      sheetMove.schedule(session.isRtl ? -distance : distance)
      return true
    }
    if (session.mode === 'history-open') {
      progressMove.schedule(clamp(-backDelta / width, 0, 1))
      return true
    }
    progressMove.schedule(clamp(session.startProgress - backDelta / width, 0, 1))
    return true
  }

  const onTouchMove = (event: TouchEvent) => {
    if (!session) {
      return
    }
    if (event.touches.length > 1) {
      // A second finger cancels the gesture instead of committing a partial drag.
      if (session.isFollowing) {
        session.lastX = session.startX
        finishGesture()
        return
      }
      resetSession()
      return
    }
    const point = readPoint(event)
    const handled = applyMove(point.x, point.y)
    if (handled && session?.isFollowing) {
      event.preventDefault()
    }
  }

  const onPointerMove = (event: PointerEvent) => {
    if (!session || event.pointerId !== session.pointerId) {
      return
    }
    applyMove(event.clientX, event.clientY)
  }

  const commitTravel = (travel: number, current: SwipeSession) =>
    travel > 0 &&
    shouldCommitSwipe({
      distance: travel,
      durationMs: performance.now() - current.startTime,
      viewportLength: current.width,
    })

  const finishGesture = () => {
    if (!session) {
      return
    }
    progressMove.flush()
    sheetMove.flush()
    const current = session
    if (!current.isFollowing) {
      resetSession()
      return
    }
    const travel = backTravelOf(current.lastX - current.startX, current.isRtl)
    const mode = current.mode
    resetSession()
    releaseSuppressClick()

    if (mode === 'dismiss') {
      flushSheetFrame = true
      if (commitTravel(travel, current)) {
        isDismissing = true
        if (prefersReducedMotion()) {
          options.onDismissSheet()
          return
        }
        const signed = current.isRtl ? -current.width : current.width
        animateSheetTo(signed, () => {
          options.onDismissSheet()
        })
        return
      }
      animateSheetTo(0)
      return
    }

    if (mode === 'history-open') {
      flushHistoryFrame = true
      if (commitTravel(-travel, current)) {
        options.onOpenHistory()
        animateHistoryTo(1)
        return
      }
      animateHistoryTo(0, hideHistoryIfClosed)
      return
    }

    flushHistoryFrame = true
    if (commitTravel(travel, current)) {
      if (options.isHistoryOpen.value) {
        options.onCloseHistory()
        return
      }
      animateHistoryTo(0, hideHistoryIfClosed)
      return
    }
    animateHistoryTo(1)
  }

  const onPointerUp = (event: PointerEvent) => {
    if (!session || event.pointerId !== session.pointerId) {
      return
    }
    finishGesture()
  }

  const sheetIsHidden = () => {
    const sheet = options.panelRef.value?.closest<HTMLElement>('[data-id="workspace-ai-sheet"]')
    if (!sheet) {
      return false
    }
    return getComputedStyle(sheet).display === 'none'
  }

  const resetGesture = () => {
    animToken += 1
    sheetAnimToken += 1
    clearAnimTimer()
    clearSheetTimer()
    progressMove.cancel()
    sheetMove.cancel()
    flushHistoryFrame = false
    flushSheetFrame = false
    resetSession()
    isDismissing = false
    isAnimating.value = false
    suppressClick.value = false
    clearSuppressClickTimer()
    publishSheet(0, false)
    if (options.isHistoryOpen.value) {
      historyVisible.value = true
      progress.value = 1
      return
    }
    historyVisible.value = false
    progress.value = 0
  }

  const onPointerCancel = (event: PointerEvent) => {
    if (!session || event.pointerId !== session.pointerId) {
      return
    }
    // Touch browsers cancel the pointer once the gesture scrolls. touchend still arrives,
    // unless the sheet was hidden first and the touch never ends on this window.
    if (event.pointerType === 'touch' || event.pointerType === 'pen') {
      if (sheetIsHidden()) {
        resetSession()
      }
      return
    }
    finishGesture()
  }

  const onTouchEnd = () => {
    if (!session) {
      return
    }
    finishGesture()
  }

  const onPointerDown = (event: PointerEvent) => {
    if (
      !options.enabled.value ||
      isDismissing ||
      session ||
      !isTouchPointer(event) ||
      overlayBlocksSwipe() ||
      blockedTarget(event.target)
    ) {
      return
    }
    suppressClick.value = false
    clearSuppressClickTimer()
    beginSession(event)
  }

  const onClickCapture = (event: MouseEvent) => {
    if (!suppressClick.value) {
      return
    }
    suppressClick.value = false
    clearSuppressClickTimer()
    event.preventDefault()
    event.stopPropagation()
  }

  watch(options.isHistoryOpen, (open) => {
    if (!options.enabled.value || session) {
      return
    }
    syncRtl()
    if (open) {
      void revealHistory()
      return
    }
    dismissHistory()
  })

  watch(options.enabled, (enabled) => {
    if (enabled) {
      return
    }
    resetSession()
    isDismissing = false
    publishSheet(0, false)
    if (!options.isHistoryOpen.value) {
      hideHistoryIfClosed()
    }
  })

  onBeforeUnmount(() => {
    clearAnimTimer()
    clearSheetTimer()
    clearSuppressClickTimer()
    progressMove.cancel()
    sheetMove.cancel()
    resetSession()
    publishSheet(0, false)
  })

  const historyStyle = computed(() => ({
    transform: historyTransform(progress.value, isRtl.value),
    transition:
      isDragging.value || prefersReducedMotion()
        ? 'none'
        : `transform ${AI_SHEET_SWIPE_MS}ms ease-out`,
  }))

  return {
    historyLayerVisible: historyVisible,
    historyStyle,
    onPointerDown,
    onClickCapture,
    resetGesture,
  }
}
