import { onBeforeUnmount, ref, toValue, watch, type Ref, type WatchSource } from 'vue'

const ANCHOR = 0.7
const GAP_REM = 0.5

export const COMPACT_SIDE_ANCHOR_TOP =
  'calc(var(--chrome-top-float-safe) + (100% - var(--chrome-top-float-safe) - var(--chrome-bottom-float-safe)) * 0.7)'

export const resolveCompactSideCenter = (input: {
  overlayHeight: number
  topBarHeight: number
  bottomBarHeight: number
  capsuleHeight: number
  gap: number
}) => {
  const bandTop = input.topBarHeight
  const bandBottom = Math.max(bandTop, input.overlayHeight - input.bottomBarHeight)
  const bandHeight = bandBottom - bandTop
  if (bandHeight <= 0) {
    return bandTop
  }
  const desired = bandTop + bandHeight * ANCHOR
  if (input.capsuleHeight >= bandHeight) {
    return bandTop + bandHeight / 2
  }
  const half = input.capsuleHeight / 2
  const gap = Math.max(0, input.gap)
  const minCenter = bandTop + half + gap
  const maxCenter = bandBottom - half - gap
  if (minCenter <= maxCenter) {
    return Math.min(maxCenter, Math.max(minCenter, desired))
  }
  return Math.min(bandBottom - half, Math.max(bandTop + half, desired))
}

const readGap = (el: HTMLElement) => {
  const rootSize = Number.parseFloat(getComputedStyle(el.ownerDocument.documentElement).fontSize)
  return (Number.isFinite(rootSize) ? rootSize : 16) * GAP_REM
}

export const useCompactSideAnchor = (options: {
  overlayEl: Ref<HTMLElement | null>
  sideEl: Ref<HTMLElement | null>
  isActive: WatchSource<boolean>
}) => {
  const top = ref(COMPACT_SIDE_ANCHOR_TOP)
  let observer: ResizeObserver | null = null

  const sync = () => {
    if (!toValue(options.isActive)) {
      return
    }
    const overlay = options.overlayEl.value
    const side = options.sideEl.value
    if (!overlay || !side) {
      return
    }
    const header = overlay.querySelector<HTMLElement>('[data-id="reader-compact-header"]')
    const menu = overlay.querySelector<HTMLElement>('[data-id="reader-compact-menu"]')
    if (!header || !menu) {
      return
    }
    const capsuleHeight = side.offsetHeight
    const topBarHeight = header.offsetHeight
    const bottomBarHeight = menu.offsetHeight
    if (capsuleHeight <= 0 || topBarHeight <= 0 || bottomBarHeight <= 0) {
      return
    }
    const center = resolveCompactSideCenter({
      overlayHeight: overlay.clientHeight,
      topBarHeight,
      bottomBarHeight,
      capsuleHeight,
      gap: readGap(overlay),
    })
    const next = `${Math.round(center)}px`
    if (top.value !== next) {
      top.value = next
    }
  }

  const bind = () => {
    observer?.disconnect()
    const overlay = options.overlayEl.value
    const side = options.sideEl.value
    if (!overlay || !side || typeof ResizeObserver === 'undefined') {
      return
    }
    observer = new ResizeObserver(() => {
      sync()
    })
    observer.observe(overlay)
    observer.observe(side)
    const header = overlay.querySelector('[data-id="reader-compact-header"]')
    const menu = overlay.querySelector('[data-id="reader-compact-menu"]')
    if (header) {
      observer.observe(header)
    }
    if (menu) {
      observer.observe(menu)
    }
  }

  watch(
    [options.overlayEl, options.sideEl, options.isActive],
    () => {
      bind()
      sync()
    },
    { flush: 'post', immediate: true },
  )

  onBeforeUnmount(() => {
    observer?.disconnect()
    observer = null
  })

  return { top }
}
