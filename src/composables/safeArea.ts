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

const CONTENT_SAFE_VAR = {
  left: '--content-safe-l',
  right: '--content-safe-r',
} as const

const SAMPLE_FRAMES = 3

type HorizontalInsets = Pick<SafeAreaInsets, 'left' | 'right'>

let contentInsets: HorizontalInsets = { left: 0, right: 0 }
let hasContentSample = false
let sampledWidth = 0
let sampledHeight = 0
let hideSettled = false
let sampleMode: 'hidden' | 'shown' | 'shown-settle' = 'shown'
let sampleFramesLeft = 0
let sampleFrame = 0
let sampleGeneration = 0

const readWindowSize = () => ({
  width: window.innerWidth,
  height: window.innerHeight,
})

const readHorizontalInsets = (): HorizontalInsets => {
  const insets = readSafeAreaInsets()
  return { left: insets.left, right: insets.right }
}

const writeContentSafeArea = (insets: HorizontalInsets) => {
  const root = document.documentElement
  root.style.setProperty(CONTENT_SAFE_VAR.left, `${insets.left}px`)
  root.style.setProperty(CONTENT_SAFE_VAR.right, `${insets.right}px`)
}

const rememberContentSafeArea = (insets: HorizontalInsets) => {
  contentInsets = insets
  hasContentSample = true
  writeContentSafeArea(insets)
  const size = readWindowSize()
  sampledWidth = size.width
  sampledHeight = size.height
}

const cancelContentSamples = () => {
  sampleFramesLeft = 0
  sampleGeneration += 1
  if (sampleFrame) {
    cancelAnimationFrame(sampleFrame)
    sampleFrame = 0
  }
}

const stepContentSample = (generation: number) => {
  sampleFrame = 0
  if (generation !== sampleGeneration || sampleMode === 'shown') {
    return
  }
  const size = readWindowSize()
  const sizeChanged = hasContentSample && (size.width !== sampledWidth || size.height !== sampledHeight)
  const hideStillApplying = sampleMode === 'hidden' && !hideSettled && !sizeChanged
  if (!hideStillApplying) {
    rememberContentSafeArea(readHorizontalInsets())
  }
  sampleFramesLeft -= 1
  if (sampleFramesLeft > 0) {
    sampleFrame = requestAnimationFrame(() => stepContentSample(generation))
  } else if (sampleMode === 'shown-settle') {
    sampleMode = 'shown'
  }
}

const scheduleContentSamples = (frames: number) => {
  sampleFramesLeft = Math.max(sampleFramesLeft, frames)
  if (!sampleFrame) {
    const generation = sampleGeneration
    sampleFrame = requestAnimationFrame(() => stepContentSample(generation))
  }
}

/**
 * Horizontal insets for the reading column.
 * While the status bar is hidden these follow the live safe area (camera and home indicator).
 * While it is visible they stay put, so showing the bar does not reflow the page.
 * A real window-size change still takes one fresh sample.
 */
export const syncContentSafeArea = (statusBarHidden: boolean, settled = false) => {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return
  }
  if (statusBarHidden) {
    if (settled) {
      hideSettled = true
    }
    sampleMode = 'hidden'
    scheduleContentSamples(SAMPLE_FRAMES)
    return
  }
  hideSettled = false
  const size = readWindowSize()
  const sizeChanged = size.width !== sampledWidth || size.height !== sampledHeight
  if (!hasContentSample || sizeChanged) {
    sampleMode = 'shown-settle'
    scheduleContentSamples(SAMPLE_FRAMES)
    return
  }
  if (sampleMode === 'shown-settle') {
    return
  }
  sampleMode = 'shown'
  cancelContentSamples()
  writeContentSafeArea(contentInsets)
}

export const resolveOverlayRoot = () => {
  if (typeof document === 'undefined') {
    return 'body'
  }
  return document.getElementById(OVERLAY_ROOT_ID) ? `#${OVERLAY_ROOT_ID}` : 'body'
}
