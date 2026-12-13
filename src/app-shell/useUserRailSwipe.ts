import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type ComputedRef, type Ref } from 'vue'
import { isShelfClaimingNext } from '@/bookshelf/shelfSwipeClaim'
import { createRafMove } from '@/components/ui/panel-resizer/rafPointerMove'
import {
  isRailSwipeBlockedTarget,
  isRtlDirection,
  isTouchPointer,
  prefersReducedMotion,
  RAIL_SWIPE_ANIMATION_MS,
  RAIL_SWIPE_AXIS_LOCK_PX,
  railSwipeOpenSign,
  railSwipeTranslateX,
  resolveRailSwipeProgress,
  shouldCommitRailOpen,
  type RailSwipeEdge,
} from './userRailSwipe'

type GestureAxis = 'undecided' | 'horizontal' | 'vertical'
type SwipeMode = 'open' | 'close'

type UserRailSwipeSession = {
  pointerId: number
  mode: SwipeMode
  startX: number
  startY: number
  startProgress: number
  startTime: number
  axis: GestureAxis
  isRtl: boolean
  edge: RailSwipeEdge
  isFollowing: boolean
  captureEl: Element | null
}

const readClientPoint = (event: PointerEvent | TouchEvent) => {
  if ('touches' in event) {
    const touch = event.touches[0] ?? event.changedTouches[0]
    return { x: touch?.clientX ?? 0, y: touch?.clientY ?? 0 }
  }
  return { x: event.clientX, y: event.clientY }
}

export const useUserRailSwipe = (options: {
  shellRef: Ref<HTMLElement | null>
  railWidth: ComputedRef<number>
  isEnabled: ComputedRef<boolean>
  canOpen?: ComputedRef<boolean>
  edge?: ComputedRef<RailSwipeEdge>
  isOpen: ComputedRef<boolean>
  onOpen: () => void
  onClose: () => void
}) => {
  const isRtl = ref(false)
  const isDragging = ref(false)
  const sessionEdge = ref<RailSwipeEdge | null>(null)
  const readEdge = (): RailSwipeEdge => options.edge?.value ?? 'start'
  const visualEdge = computed(() => sessionEdge.value ?? readEdge())
  const isAnimating = ref(false)
  const isOverlayVisible = ref(false)
  const progress = ref(0)
  const suppressClick = ref(false)

  let session: UserRailSwipeSession | null = null
  let animTimer = 0
  let suppressClickTimer = 0
  let dirObserver: MutationObserver | undefined

  const syncRtl = () => {
    isRtl.value = isRtlDirection(options.shellRef.value)
  }

  const prefersSnap = () => prefersReducedMotion()

  const applyProgress = (next: number) => {
    progress.value = next
  }

  const progressMove = createRafMove(applyProgress)

  const clearAnimTimer = () => {
    if (!animTimer) {
      return
    }
    window.clearTimeout(animTimer)
    animTimer = 0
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
    // The compatibility click is dispatched before the next task when the
    // browser still emits one. preventDefault() on touchmove cancels it, so
    // the latch must not wait for a click that never arrives.
    suppressClickTimer = window.setTimeout(() => {
      suppressClickTimer = 0
      suppressClick.value = false
    }, 0)
  }

  let flushTransitionFrame = false

  const hideOverlayIfClosed = () => {
    if (!options.isOpen.value && !session) {
      isOverlayVisible.value = false
      progress.value = 0
    }
    isAnimating.value = false
  }

  const animateTo = (next: number, done?: () => void) => {
    progressMove.cancel()
    if (prefersSnap() || progress.value === next) {
      progress.value = next
      isAnimating.value = false
      done?.()
      return
    }
    isAnimating.value = true
    const run = () => {
      if (!isAnimating.value) {
        return
      }
      progress.value = next
      clearAnimTimer()
      animTimer = window.setTimeout(() => {
        animTimer = 0
        isAnimating.value = false
        done?.()
      }, RAIL_SWIPE_ANIMATION_MS + 40)
    }
    // After a drag, wait a frame so `transition: none` is cleared before
    // the target transform changes. Same-tick updates skip the CSS slide-out.
    if (flushTransitionFrame) {
      flushTransitionFrame = false
      void nextTick(() => {
        requestAnimationFrame(run)
      })
      return
    }
    run()
  }

  const revealOverlay = async () => {
    isOverlayVisible.value = true
    if (progress.value > 0 || prefersSnap()) {
      animateTo(1)
      return
    }
    await nextTick()
    requestAnimationFrame(() => {
      if (session || !options.isOpen.value) {
        return
      }
      animateTo(1)
    })
  }

  const dismissOverlay = () => {
    if (isAnimating.value) {
      return
    }
    if (progress.value <= 0 || prefersSnap() || !options.isEnabled.value) {
      hideOverlayIfClosed()
      return
    }
    animateTo(0, hideOverlayIfClosed)
  }

  const detachWindowListeners = () => {
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerCancel)
    window.removeEventListener('touchmove', onTouchMove)
    window.removeEventListener('touchend', onTouchEnd)
    window.removeEventListener('touchcancel', onTouchEnd)
  }

  const releasePointerCapture = () => {
    if (!session?.captureEl) {
      return
    }
    try {
      if (session.captureEl.hasPointerCapture(session.pointerId)) {
        session.captureEl.releasePointerCapture(session.pointerId)
      }
    } catch {
      // The element may already have been unmounted.
    }
  }

  const resetSession = () => {
    releasePointerCapture()
    session = null
    sessionEdge.value = null
    isDragging.value = false
    detachWindowListeners()
  }

  const beginSession = (event: PointerEvent, mode: SwipeMode) => {
    syncRtl()
    const captureEl = event.currentTarget instanceof Element ? event.currentTarget : null
    // Opening waits until the drag is clearly toward the rail. Capturing on
    // pointerdown would steal the bookshelf swiper's opposite-direction swipe.
    if (mode !== 'open' && captureEl) {
      try {
        captureEl.setPointerCapture(event.pointerId)
      } catch {
        // Some hosts reject capture on detached or inert nodes.
      }
    }
    const edge = readEdge()
    sessionEdge.value = edge
    session = {
      pointerId: event.pointerId,
      mode,
      startX: event.clientX,
      startY: event.clientY,
      startProgress: mode === 'open' ? 0 : progress.value,
      startTime: performance.now(),
      axis: 'undecided',
      isRtl: isRtl.value,
      edge,
      isFollowing: false,
      captureEl: mode === 'open' ? null : captureEl,
    }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('touchend', onTouchEnd)
    window.addEventListener('touchcancel', onTouchEnd)
  }

  const followProgress = (clientX: number) => {
    if (!session) {
      return
    }
    const next = resolveRailSwipeProgress(
      session.startProgress,
      clientX - session.startX,
      options.railWidth.value,
      session.isRtl,
      session.edge,
    )
    progressMove.schedule(next)
  }

  const applyMove = (clientX: number, clientY: number) => {
    if (!session) {
      return false
    }

    const deltaX = clientX - session.startX
    const deltaY = clientY - session.startY
    if (session.axis === 'undecided') {
      const axisX = Math.abs(deltaX)
      const axisY = Math.abs(deltaY)
      if (Math.max(axisX, axisY) < RAIL_SWIPE_AXIS_LOCK_PX) {
        return false
      }
      session.axis = axisX >= axisY ? 'horizontal' : 'vertical'
    }
    if (session.axis !== 'horizontal') {
      return false
    }

    const isOpening = session.mode === 'open'
    if (isOpening && !session.isFollowing && isShelfClaimingNext()) {
      resetSession()
      return false
    }

    const inlineDelta = deltaX * railSwipeOpenSign(session.isRtl, session.edge)
    if (!session.isFollowing) {
      const shouldFollow = isOpening ? inlineDelta > 0 : inlineDelta < 0
      if (!shouldFollow) {
        if (isOpening) {
          resetSession()
          return false
        }
        return true
      }
      session.isFollowing = true
      isDragging.value = true
      suppressClick.value = true
      if (isOpening) {
        isOverlayVisible.value = true
        progress.value = 0
      }
    }
    followProgress(clientX)
    return true
  }

  const onTouchMove = (event: TouchEvent) => {
    if (!session) {
      return
    }
    const mode = session.mode
    const point = readClientPoint(event)
    const handled = applyMove(point.x, point.y)
    if (!handled || !session) {
      return
    }
    if (mode === 'close' || session.isFollowing) {
      event.preventDefault()
    }
  }

  const onPointerMove = (event: PointerEvent) => {
    if (!session || event.pointerId !== session.pointerId) {
      return
    }
    applyMove(event.clientX, event.clientY)
  }

  const finishGesture = () => {
    if (!session) {
      return
    }
    progressMove.flush()
    const current = session
    const nextOpen = current.isFollowing
      ? shouldCommitRailOpen({
          progress: progress.value,
          startProgress: current.startProgress,
          railWidth: options.railWidth.value,
          durationMs: performance.now() - current.startTime,
          mode: current.mode,
        })
      : options.isOpen.value
    const followed = current.isFollowing
    flushTransitionFrame = followed
    resetSession()
    if (followed) {
      releaseSuppressClick()
    }
    if (nextOpen) {
      if (!options.isOpen.value) {
        options.onOpen()
        return
      }
      animateTo(1)
      return
    }
    if (options.isOpen.value) {
      // `isOpen` watch already runs `dismissOverlay`; calling it again here
      // would see progress=0 and unmount before the slide-out paints.
      options.onClose()
      return
    }
    dismissOverlay()
  }

  const onPointerUp = (event: PointerEvent) => {
    if (!session || event.pointerId !== session.pointerId) {
      return
    }
    finishGesture()
  }

  const onPointerCancel = (event: PointerEvent) => {
    if (!session || event.pointerId !== session.pointerId) {
      return
    }
    // Mobile browsers cancel pointer events on buttons and scrollers; touchmove/touchend continue.
    if (event.pointerType === 'touch' || event.pointerType === 'pen') {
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

  const onOpenPointerDown = (event: PointerEvent) => {
    if (
      options.canOpen?.value === false ||
      !options.isEnabled.value ||
      options.isOpen.value ||
      isOverlayVisible.value ||
      session ||
      !isTouchPointer(event) ||
      isRailSwipeBlockedTarget(event.target)
    ) {
      return
    }
    beginSession(event, 'open')
  }

  const onClosePointerDown = (event: PointerEvent) => {
    if (!options.isEnabled.value || !isOverlayVisible.value || !isTouchPointer(event)) {
      return
    }
    if (session && !session.isFollowing) {
      resetSession()
    }
    if (session) {
      return
    }
    suppressClick.value = false
    clearSuppressClickTimer()
    beginSession(event, 'close')
  }

  const onBackdropClick = () => {
    if (suppressClick.value) {
      suppressClick.value = false
      return
    }
    if (session?.isFollowing) {
      return
    }
    if (session) {
      resetSession()
    }
    options.onClose()
  }

  const onRailClickCapture = (event: MouseEvent) => {
    if (!suppressClick.value) {
      return
    }
    suppressClick.value = false
    event.preventDefault()
    event.stopPropagation()
  }

  watch(
    () => options.isOpen.value,
    (open) => {
      if (session) {
        return
      }
      syncRtl()
      if (open) {
        void revealOverlay()
        return
      }
      dismissOverlay()
    },
    { immediate: true },
  )

  watch(
    () => options.isEnabled.value,
    (enabled) => {
      if (enabled) {
        return
      }
      const wasPreview = !!session && session.mode === 'open' && !options.isOpen.value
      resetSession()
      if (wasPreview || !options.isOpen.value) {
        hideOverlayIfClosed()
      }
    },
  )

  onMounted(() => {
    syncRtl()
    if (typeof MutationObserver === 'undefined') {
      return
    }
    dirObserver = new MutationObserver(() => {
      syncRtl()
    })
    dirObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['dir'] })
  })

  onBeforeUnmount(() => {
    clearAnimTimer()
    clearSuppressClickTimer()
    progressMove.cancel()
    resetSession()
    dirObserver?.disconnect()
  })

  const railStyle = computed(() => ({
    width: `${options.railWidth.value}px`,
    transform: `translateX(${railSwipeTranslateX(progress.value, isRtl.value, visualEdge.value)})`,
    transition: isDragging.value || prefersSnap() ? 'none' : `transform ${RAIL_SWIPE_ANIMATION_MS}ms ease-out`,
  }))

  const backdropStyle = computed(() => ({
    opacity: String(progress.value),
    transition: isDragging.value || prefersSnap() ? 'none' : `opacity ${RAIL_SWIPE_ANIMATION_MS}ms ease-out`,
  }))

  return {
    isRtl,
    isDragging,
    isOverlayVisible,
    railStyle,
    backdropStyle,
    onOpenPointerDown,
    onClosePointerDown,
    onBackdropClick,
    onRailClickCapture,
  }
}
