import { computed, nextTick, onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

const SWIPE_THRESHOLD = 60
const AXIS_LOCK_THRESHOLD_PX = 12
const CLOSE_ANIMATION_DURATION = 350
const HANDLE_CURVE_MAX = 6

type SwipeCloseGestureAxis = 'undecided' | 'horizontal' | 'vertical'

export const useBottomSheetDrag = (options: {
  panelRef: Ref<HTMLElement | null>
  handleRef: Ref<HTMLElement | null>
  headerRef?: Ref<HTMLElement | null>
  scrollContentRef: Ref<HTMLElement | null>
  onClose: () => void
}) => {
  const touchStartY = ref(0)
  const touchStartX = ref(0)
  const touchCurrentY = ref(0)
  const isPointerDown = ref(false)
  const isDragging = ref(false)
  const canSwipeToClose = ref(false)
  const swipeCloseGestureAxis = ref<SwipeCloseGestureAxis>('undecided')
  const isClosing = ref(false)
  const closeTranslateY = ref(0)
  let closeTimer = 0
  let shouldSuppressClick = false
  let ownsPull = false

  const getClientY = (event: TouchEvent | MouseEvent) =>
    'touches' in event ? event.touches[0]?.clientY ?? 0 : event.clientY

  const getClientX = (event: TouchEvent | MouseEvent) =>
    'touches' in event ? event.touches[0]?.clientX ?? 0 : event.clientX

  const findScrollableAt = (target: Node | null) => {
    const root = options.scrollContentRef.value
    if (!root || !target) {
      return null
    }
    let el = target instanceof HTMLElement ? target : target.parentElement
    while (el && root.contains(el)) {
      const style = getComputedStyle(el)
      const canScrollY =
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        el.scrollHeight > el.clientHeight
      if (canScrollY) {
        return el
      }
      el = el.parentElement
    }
    return null
  }

  const isFormFieldTarget = (target: EventTarget | null) => {
    const el = target instanceof Element ? target : null
    return !!el?.closest('input, textarea, select, [data-no-sheet-drag]')
  }

  const getCanSwipeToClose = (target: EventTarget | null) => {
    const el = target instanceof Node ? target : null
    if (!el) {
      return false
    }
    if (options.handleRef.value?.contains(el) || options.headerRef?.value?.contains(el)) {
      return true
    }
    const scrollRoot = options.scrollContentRef.value
    if (scrollRoot?.contains(el)) {
      const scrollEl = findScrollableAt(el) ?? scrollRoot
      return scrollEl.scrollTop <= 0
    }
    return false
  }

  const resetGesture = () => {
    ownsPull = false
    isPointerDown.value = false
    isDragging.value = false
    swipeCloseGestureAxis.value = 'undecided'
    document.removeEventListener('mousemove', onMouseMove)
    document.removeEventListener('mouseup', onMouseUp)
  }

  const onPointerDown = (event: TouchEvent | MouseEvent) => {
    if (isClosing.value || isFormFieldTarget(event.target)) {
      return
    }
    shouldSuppressClick = false
    ownsPull = false
    touchStartY.value = getClientY(event)
    touchStartX.value = getClientX(event)
    touchCurrentY.value = touchStartY.value
    swipeCloseGestureAxis.value = 'undecided'
    canSwipeToClose.value = getCanSwipeToClose(event.target)
    isPointerDown.value = true
    isDragging.value = false
  }

  const onPointerMove = (event: TouchEvent | MouseEvent) => {
    if (!isPointerDown.value || isClosing.value) {
      return
    }
    const clientY = getClientY(event)
    const clientX = getClientX(event)
    const deltaY = clientY - touchStartY.value
    const deltaX = clientX - touchStartX.value

    if (swipeCloseGestureAxis.value === 'horizontal') {
      return
    }

    if (canSwipeToClose.value && deltaY > Math.abs(deltaX)) {
      ownsPull = true
    }

    if (ownsPull) {
      if ('touches' in event) {
        event.preventDefault()
      }
      swipeCloseGestureAxis.value = 'vertical'
      if (deltaY > 0 && (deltaY >= AXIS_LOCK_THRESHOLD_PX || isDragging.value)) {
        isDragging.value = true
        touchCurrentY.value = clientY
        return
      }
      touchCurrentY.value = touchStartY.value
      isDragging.value = false
      return
    }

    if (swipeCloseGestureAxis.value === 'undecided') {
      const axisX = Math.abs(deltaX)
      const axisY = Math.abs(deltaY)
      if (Math.max(axisX, axisY) < AXIS_LOCK_THRESHOLD_PX) {
        return
      }
      if (axisX >= axisY) {
        swipeCloseGestureAxis.value = 'horizontal'
        return
      }
      swipeCloseGestureAxis.value = 'vertical'
    }

    if (!canSwipeToClose.value || deltaY <= 0) {
      return
    }

    if ('touches' in event) {
      event.preventDefault()
    }
    isDragging.value = true
    touchCurrentY.value = clientY
  }

  const finishClose = () => {
    if (closeTimer) {
      window.clearTimeout(closeTimer)
    }
    closeTimer = 0
    isClosing.value = false
    closeTranslateY.value = 0
    options.onClose()
  }

  const beginClose = (delta: number) => {
    isClosing.value = true
    closeTranslateY.value = delta
    nextTick(() => {
      closeTranslateY.value = typeof window !== 'undefined' ? window.innerHeight : 800
    })
    closeTimer = window.setTimeout(finishClose, CLOSE_ANIMATION_DURATION + 50)
  }

  const onPointerUp = () => {
    if (!isPointerDown.value) {
      return
    }
    const didDrag = isDragging.value
    const delta = didDrag ? touchCurrentY.value - touchStartY.value : 0
    resetGesture()
    if (didDrag) {
      shouldSuppressClick = true
    }
    if (delta > SWIPE_THRESHOLD) {
      beginClose(delta)
    }
  }

  const onClickCapture = (event: MouseEvent) => {
    if (!shouldSuppressClick) {
      return
    }
    shouldSuppressClick = false
    event.preventDefault()
    event.stopPropagation()
  }

  const onMouseMove = (event: MouseEvent) => {
    onPointerMove(event)
  }

  const onMouseUp = () => {
    onPointerUp()
  }

  const onMouseDown = (event: MouseEvent) => {
    if (isClosing.value) {
      return
    }
    onPointerDown(event)
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
  }

  const onTouchMove = (event: TouchEvent) => {
    onPointerMove(event)
  }

  const attachTouchListeners = () => {
    options.panelRef.value?.addEventListener('touchmove', onTouchMove, { passive: false })
  }

  const detachTouchListeners = () => {
    options.panelRef.value?.removeEventListener('touchmove', onTouchMove)
  }

  const onTransitionEnd = (event: TransitionEvent) => {
    if (event.propertyName !== 'transform' || !isClosing.value) {
      return
    }
    finishClose()
  }

  const dragOffset = computed(() => {
    if (!isDragging.value || touchCurrentY.value <= touchStartY.value) {
      return 0
    }
    return touchCurrentY.value - touchStartY.value
  })

  const handleCurveDepth = computed(() => Math.min(dragOffset.value * 0.5, HANDLE_CURVE_MAX))

  const handlePath = computed(
    () => `M 0 5 L 20 ${5 + handleCurveDepth.value} L 40 5`,
  )

  const translateY = computed(() => {
    if (isClosing.value) {
      return closeTranslateY.value
    }
    return dragOffset.value
  })

  const panelStyle = computed((): Record<string, string | undefined> => {
    if (translateY.value <= 0 && !isClosing.value) {
      return {}
    }
    return {
      transform: `translate3d(0, ${translateY.value}px, 0)`,
      transition: isClosing.value
        ? `transform ${CLOSE_ANIMATION_DURATION}ms ease-out`
        : isDragging.value
          ? 'none'
          : 'transform 0.2s ease-out',
    }
  })

  onMounted(() => {
    nextTick(() => {
      attachTouchListeners()
    })
  })

  onBeforeUnmount(() => {
    if (closeTimer) {
      window.clearTimeout(closeTimer)
    }
    document.removeEventListener('mousemove', onMouseMove)
    document.removeEventListener('mouseup', onMouseUp)
    detachTouchListeners()
  })

  return {
    isDragging,
    isClosing,
    handlePath,
    panelStyle,
    onPointerDown,
    onPointerUp,
    onMouseDown,
    onClickCapture,
    onTransitionEnd,
  }
}
