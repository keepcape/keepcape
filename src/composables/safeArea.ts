export const OVERLAY_ROOT_ID = 'overlay-root'

export type SafeAreaInsets = {
  top: number
  right: number
  bottom: number
  left: number
}

export type SafeViewportRect = {
  top: number
  right: number
  bottom: number
  left: number
  width: number
  height: number
  insets: SafeAreaInsets
}

const SAFE_VAR: Record<keyof SafeAreaInsets, string> = {
  top: '--safe-t',
  right: '--safe-r',
  bottom: '--safe-b',
  left: '--safe-l',
}

const parseCssPx = (value: string) => {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : 0
}

export const readSafeAreaInsets = (root?: Element | null): SafeAreaInsets => {
  if (typeof document === 'undefined') {
    return { top: 0, right: 0, bottom: 0, left: 0 }
  }
  const style = getComputedStyle(root ?? document.documentElement)
  return {
    top: parseCssPx(style.getPropertyValue(SAFE_VAR.top)),
    right: parseCssPx(style.getPropertyValue(SAFE_VAR.right)),
    bottom: parseCssPx(style.getPropertyValue(SAFE_VAR.bottom)),
    left: parseCssPx(style.getPropertyValue(SAFE_VAR.left)),
  }
}

export const getSafeViewportRect = (gutter = 0): SafeViewportRect => {
  const insets = readSafeAreaInsets()
  const top = Math.max(gutter, insets.top)
  const rightInset = Math.max(gutter, insets.right)
  const bottomInset = Math.max(gutter, insets.bottom)
  const left = Math.max(gutter, insets.left)
  const width = Math.max(0, window.innerWidth - left - rightInset)
  const height = Math.max(0, window.innerHeight - top - bottomInset)
  return {
    top,
    right: left + width,
    bottom: top + height,
    left,
    width,
    height,
    insets,
  }
}

export const resolveOverlayRoot = () => {
  if (typeof document === 'undefined') {
    return 'body'
  }
  return document.getElementById(OVERLAY_ROOT_ID) ? `#${OVERLAY_ROOT_ID}` : 'body'
}
