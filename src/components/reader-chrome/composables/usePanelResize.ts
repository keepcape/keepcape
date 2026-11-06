import { computed, onBeforeUnmount, ref, type Ref } from 'vue'
import {
  beginOverlayPointerLock,
  endOverlayPointerLock,
} from '@/components/ui/panel-resizer/overlayPointerLock'
import {
  DEFAULT_PANEL_WIDTH,
  LEFT_PANEL_WIDTH_KEY,
  MAX_PANEL_WIDTH_RATIO,
  MIN_PANEL_WIDTH,
  RIGHT_PANEL_WIDTH_KEY,
} from '../constants'

const readStoredWidth = (key: string) => {
  try {
    const raw = localStorage.getItem(key)
    const value = raw ? Number.parseFloat(raw) : Number.NaN
    return Number.isFinite(value) && value >= MIN_PANEL_WIDTH ? value : DEFAULT_PANEL_WIDTH
  } catch {
    return DEFAULT_PANEL_WIDTH
  }
}

const writeStoredWidth = (key: string, value: number) => {
  try {
    localStorage.setItem(key, String(Math.round(value)))
  } catch {
    /* ignore quota */
  }
}

export const nextPanelWidth = (
  edge: 'start' | 'end',
  startWidth: number,
  startX: number,
  clientX: number,
  isRtl: boolean,
) => {
  const physicalDelta = clientX - startX
  const inlineDelta = isRtl ? -physicalDelta : physicalDelta
  return edge === 'start' ? startWidth + inlineDelta : startWidth - inlineDelta
}

const isRtlElement = (element: HTMLElement | null) =>
  !!element && getComputedStyle(element).direction === 'rtl'

export const usePanelResize = (options: {
  hostEl: Ref<HTMLElement | null>
  dirEl?: Ref<HTMLElement | null>
  isResizing: Ref<boolean>
}) => {
  const leftWidth = ref(readStoredWidth(LEFT_PANEL_WIDTH_KEY))
  const rightWidth = ref(readStoredWidth(RIGHT_PANEL_WIDTH_KEY))

  type Session = {
    edge: 'start' | 'end'
    startX: number
    startWidth: number
    containerWidth: number
    pointerId: number
    isRtl: boolean
  }

  let session: Session | null = null

  const clampWidth = (width: number, containerWidth: number) => {
    const max = Math.max(MIN_PANEL_WIDTH, containerWidth * MAX_PANEL_WIDTH_RATIO)
    return Math.min(max, Math.max(MIN_PANEL_WIDTH, width))
  }

  const onPointerMove = (event: PointerEvent) => {
    if (!session) {
      return
    }
    const next = nextPanelWidth(
      session.edge,
      session.startWidth,
      session.startX,
      event.clientX,
      session.isRtl,
    )
    const clamped = clampWidth(next, session.containerWidth)
    if (session.edge === 'start') {
      leftWidth.value = clamped
    } else {
      rightWidth.value = clamped
    }
  }

  const endResize = (event?: PointerEvent) => {
    if (!session) {
      return
    }
    const current = session
    session = null
    options.isResizing.value = false
    endOverlayPointerLock()
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', endResize)
    if (event) {
      try {
        ;(event.target as HTMLElement | null)?.releasePointerCapture?.(current.pointerId)
      } catch {
        /* already released */
      }
    }
    writeStoredWidth(LEFT_PANEL_WIDTH_KEY, leftWidth.value)
    writeStoredWidth(RIGHT_PANEL_WIDTH_KEY, rightWidth.value)
  }

  const beginResize = (edge: 'start' | 'end', event: PointerEvent) => {
    event.preventDefault()
    const containerWidth = options.hostEl.value?.clientWidth ?? window.innerWidth
    session = {
      edge,
      startX: event.clientX,
      startWidth: edge === 'start' ? leftWidth.value : rightWidth.value,
      containerWidth,
      pointerId: event.pointerId,
      isRtl: isRtlElement(options.dirEl?.value ?? options.hostEl.value),
    }
    options.isResizing.value = true
    beginOverlayPointerLock()
    ;(event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', endResize)
  }

  onBeforeUnmount(() => {
    endResize()
  })

  return {
    leftWidth,
    rightWidth,
    beginResize,
  }
}

export const usePanelWidthStyle = (width: Ref<number>) =>
  computed(() => ({ width: `${width.value}px` }))
