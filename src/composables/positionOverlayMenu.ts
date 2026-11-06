import { getSafeViewportRect } from './safeArea'

const DEFAULT_GAP = 4
const DEFAULT_MAX_HEIGHT = 240

export type OverlayMenuPlacement = {
  top: string
  maxHeight: string
  openAbove: boolean
}

export const COMPACT_MENU_SELECTOR = '[data-id="reader-compact-menu"]'

export const readCompactBottomReserve = (root: HTMLElement) => {
  const bar = root.querySelector<HTMLElement>(COMPACT_MENU_SELECTOR)
  return bar?.getBoundingClientRect().height ?? 0
}

export const overlayMenuInlineEnd = (
  trigger: HTMLElement,
  root: HTMLElement,
  isRtl: boolean,
) => {
  const rect = trigger.getBoundingClientRect()
  const rootRect = root.getBoundingClientRect()
  return Math.max(0, isRtl ? rect.left - rootRect.left : rootRect.right - rect.right)
}

export const positionOverlayMenu = (options: {
  trigger: HTMLElement
  root: HTMLElement
  menuHeight?: number
  gap?: number
  maxHeight?: number
  preferAbove?: boolean
  bottomReserve?: number
}): OverlayMenuPlacement => {
  const gap = options.gap ?? DEFAULT_GAP
  const maxHeight = options.maxHeight ?? DEFAULT_MAX_HEIGHT
  const bottomReserve = Math.max(0, options.bottomReserve ?? 0)
  const rect = options.trigger.getBoundingClientRect()
  const rootRect = options.root.getBoundingClientRect()
  const safe = getSafeViewportRect()
  const safeTopLocal = Math.max(0, safe.top - rootRect.top)
  const safeBottomLocal = Math.min(rootRect.height, safe.bottom - rootRect.top) - bottomReserve
  const spaceBelow = safeBottomLocal - (rect.bottom - rootRect.top) - gap
  const spaceAbove = rect.top - rootRect.top - safeTopLocal - gap
  const measuredHeight = options.menuHeight && options.menuHeight > 0 ? options.menuHeight : maxHeight
  const needed = Math.min(measuredHeight, maxHeight)
  const openAbove = options.preferAbove === true || (spaceBelow < needed && spaceAbove > spaceBelow)
  const available = Math.max(80, openAbove ? spaceAbove : spaceBelow)
  const clampedMax = Math.min(maxHeight, available)
  const height = Math.min(measuredHeight, clampedMax)
  const top = openAbove
    ? rect.top - gap - height - rootRect.top + options.root.scrollTop
    : rect.bottom + gap - rootRect.top + options.root.scrollTop
  return {
    top: `${Math.max(safeTopLocal, top)}px`,
    maxHeight: `${clampedMax}px`,
    openAbove,
  }
}
