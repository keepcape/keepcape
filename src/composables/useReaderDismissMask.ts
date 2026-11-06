import {
  computed,
  inject,
  onBeforeUnmount,
  provide,
  ref,
  toValue,
  watch,
  type InjectionKey,
  type MaybeRefOrGetter,
} from 'vue'

export const READER_DISMISS_MASK_ID = 'reader-dismiss-mask'

/** Covers the click that follows pointerup, without eating a later tap. */
const DISMISS_CLICK_SUPPRESS_MS = 50

let suppressContentClickUntil = 0

export const markDismissClickSuppressed = (ms = DISMISS_CLICK_SUPPRESS_MS) => {
  suppressContentClickUntil = Date.now() + ms
}

export const shouldSuppressDismissClick = () => Date.now() < suppressContentClickUntil

const maskSelector = `[data-id="${READER_DISMISS_MASK_ID}"]`

export const isReaderDismissMaskEvent = (event?: Event) => {
  const target = event?.target
  return target instanceof Element && Boolean(target.closest(maskSelector))
}

type DismissLayer = {
  id: number
  close: () => void
}

type ReaderDismissMaskApi = {
  register: (close: () => void) => () => void
}

const READER_DISMISS_MASK_KEY: InjectionKey<ReaderDismissMaskApi> = Symbol('reader-dismiss-mask')

const bindDismissLayer = (
  api: ReaderDismissMaskApi,
  isOpen: MaybeRefOrGetter<boolean>,
  close: () => void,
) => {
  let unregister: (() => void) | null = null

  const sync = (open: boolean) => {
    if (open) {
      if (!unregister) {
        unregister = api.register(close)
      }
      return
    }
    unregister?.()
    unregister = null
  }

  watch(() => toValue(isOpen), sync, { immediate: true })

  onBeforeUnmount(() => {
    unregister?.()
    unregister = null
  })
}

const capturePointer = (event: PointerEvent) => {
  const current = event.currentTarget
  if (!(current instanceof Element)) {
    return
  }
  try {
    current.setPointerCapture(event.pointerId)
  } catch {
    // The pointer can already be inactive.
  }
}

export const provideReaderDismissMask = () => {
  const layers = ref<DismissLayer[]>([])
  const isHoldingGesture = ref(false)
  let nextId = 1
  let releaseHoldTimer = 0

  const register = (close: () => void) => {
    const id = nextId
    nextId += 1
    layers.value = [...layers.value, { id, close }]
    return () => {
      layers.value = layers.value.filter((layer) => layer.id !== id)
    }
  }

  const api: ReaderDismissMaskApi = { register }
  provide(READER_DISMISS_MASK_KEY, api)

  const isActive = computed(() => layers.value.length > 0 || isHoldingGesture.value)

  const closeTop = () => {
    const top = layers.value[layers.value.length - 1]
    top?.close()
  }

  const onGestureEnd = () => {
    markDismissClickSuppressed()
    releaseHoldSoon()
  }

  const detachGestureEnd = () => {
    window.removeEventListener('pointerup', onGestureEnd, true)
    window.removeEventListener('pointercancel', onGestureEnd, true)
  }

  const releaseHoldSoon = () => {
    window.clearTimeout(releaseHoldTimer)
    detachGestureEnd()
    // pointerup runs before click. Wait until that click has been dispatched.
    releaseHoldTimer = window.setTimeout(() => {
      releaseHoldTimer = 0
      isHoldingGesture.value = false
    }, 0)
  }

  const onPointerDown = (event: PointerEvent) => {
    event.preventDefault()
    event.stopPropagation()
    capturePointer(event)
    markDismissClickSuppressed()
    isHoldingGesture.value = true
    detachGestureEnd()
    window.addEventListener('pointerup', onGestureEnd, true)
    window.addEventListener('pointercancel', onGestureEnd, true)
    closeTop()
  }

  const onPointerUp = (event: PointerEvent) => {
    event.preventDefault()
    event.stopPropagation()
    onGestureEnd()
  }

  const onPointerCancel = (event: PointerEvent) => {
    event.preventDefault()
    event.stopPropagation()
    onGestureEnd()
  }

  const onClick = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
  }

  const bind = (isOpen: MaybeRefOrGetter<boolean>, close: () => void) => {
    bindDismissLayer(api, isOpen, close)
  }

  onBeforeUnmount(() => {
    window.clearTimeout(releaseHoldTimer)
    detachGestureEnd()
  })

  return { isActive, closeTop, bind, onPointerDown, onPointerUp, onPointerCancel, onClick }
}

export const useReaderDismissMask = (
  isOpen: MaybeRefOrGetter<boolean>,
  close: () => void,
) => {
  const api = inject(READER_DISMISS_MASK_KEY, null)
  if (!api) {
    return
  }
  bindDismissLayer(api, isOpen, close)
}
