import { onBeforeUnmount, onMounted, toValue, type MaybeRefOrGetter } from 'vue'
import { isReaderDismissMaskEvent } from './useReaderDismissMask'

type DismissListener = (event?: Event) => void

const foreignPointerListeners = new Set<DismissListener>()

const toEvent = (payload: unknown): Event | undefined => {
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

const toRootElement = (root: unknown): HTMLElement | null => {
  if (root instanceof HTMLElement) {
    return root
  }
  if (root && typeof root === 'object' && '$el' in root) {
    const el = (root as { $el: unknown }).$el
    if (el instanceof HTMLElement) {
      return el
    }
  }
  return null
}

const toRootElements = (roots: Array<unknown>) =>
  roots.map(toRootElement).filter((root): root is HTMLElement => !!root)

const isInsideRoots = (
  event: Event | undefined,
  roots: Array<HTMLElement | null | undefined>,
) => {
  const nodes = toRootElements(roots)
  if (nodes.length === 0) {
    return false
  }
  if (!event) {
    return false
  }
  const path = typeof event.composedPath === 'function' ? event.composedPath() : []
  if (nodes.some((root) => path.includes(root))) {
    return true
  }
  const target = event.target
  if (!(target instanceof Node)) {
    return false
  }
  return nodes.some((root) => root === target || root.contains(target))
}

/** Forward pointer events that happen inside the reader (including iframes). */
export const emitForeignPointer = (payload?: unknown) => {
  const event = toEvent(payload)
  for (const listener of foreignPointerListeners) {
    listener(event)
  }
}

/**
 * Close a layer when the user points outside it.
 * Host UI uses document pointerdown; iframe / nested documents use
 * window.blur (iframe focused) plus emitForeignPointer from reader events.
 */
export const useDismissOnOutside = (options: {
  isOpen: MaybeRefOrGetter<boolean>
  getRoots: () => Array<HTMLElement | null | undefined>
  onDismiss: () => void
  swallowFollowingClick?: boolean
}) => {
  let swallowTimer: ReturnType<typeof setTimeout> | undefined
  let swallowClick: ((event: MouseEvent) => void) | undefined

  const releasePointerEnd = () => {
    document.removeEventListener('pointerup', onPointerEnd, true)
    document.removeEventListener('pointercancel', onPointerEnd, true)
  }

  const clearSwallowedClick = () => {
    releasePointerEnd()
    if (swallowTimer) {
      clearTimeout(swallowTimer)
      swallowTimer = undefined
    }
    if (swallowClick) {
      document.removeEventListener('click', swallowClick, true)
      swallowClick = undefined
    }
  }

  const onPointerEnd = () => {
    releasePointerEnd()
    swallowTimer = setTimeout(clearSwallowedClick, 0)
  }

  const armSwallowedClick = () => {
    clearSwallowedClick()
    const stopClick = (event: MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
      clearSwallowedClick()
    }
    swallowClick = stopClick
    document.addEventListener('click', stopClick, true)
    document.addEventListener('pointerup', onPointerEnd, true)
    document.addEventListener('pointercancel', onPointerEnd, true)
  }

  const dismissIfOutside = (event?: Event) => {
    if (!toValue(options.isOpen)) {
      return false
    }
    if (isReaderDismissMaskEvent(event)) {
      return false
    }
    if (isInsideRoots(event, options.getRoots())) {
      return false
    }
    options.onDismiss()
    return true
  }

  const onPointerDown = (event: PointerEvent) => {
    if (!dismissIfOutside(event) || !options.swallowFollowingClick) {
      return
    }
    armSwallowedClick()
  }

  const onWindowBlur = () => {
    if (!toValue(options.isOpen)) {
      return
    }
    requestAnimationFrame(() => {
      const active = document.activeElement
      if (!(active instanceof HTMLIFrameElement)) {
        return
      }
      const roots = toRootElements(options.getRoots())
      if (roots.some((root) => root.contains(active))) {
        return
      }
      options.onDismiss()
    })
  }

  onMounted(() => {
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('blur', onWindowBlur)
    foreignPointerListeners.add(dismissIfOutside)
  })

  onBeforeUnmount(() => {
    document.removeEventListener('pointerdown', onPointerDown, true)
    window.removeEventListener('blur', onWindowBlur)
    foreignPointerListeners.delete(dismissIfOutside)
    clearSwallowedClick()
  })
}
