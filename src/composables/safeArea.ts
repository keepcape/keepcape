import { getHostContext, hasHostContext } from '@/hostContext'

export const OVERLAY_ROOT_ID = 'overlay-root'

/** hw.machine for iPhone Duo. UIDevice.model and Safari's user agent only say iPhone. */
const IPHONE_DUO_MODEL = 'iPhone19,4'
const SCREEN_TOLERANCE_PX = 8
const FOLDED_COVER_SCREEN = { width: 466, height: 678 }
const FOLDED_TOP_PX = 12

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

const CONTENT_SAFE_VAR: Record<keyof SafeAreaInsets, string> = {
  top: '--content-safe-t',
  right: '--content-safe-r',
  bottom: '--content-safe-b',
  left: '--content-safe-l',
}

const SAMPLE_FRAMES = 3

let contentInsets: SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 }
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

const isIphoneDuo = () =>
  hasHostContext() && getHostContext().device.getModel() === IPHONE_DUO_MODEL

const matchesScreen = (width: number, height: number, targetWidth: number, targetHeight: number) => {
  const near = (value: number, target: number) => Math.abs(value - target) <= SCREEN_TOLERANCE_PX
  return (
    (near(width, targetWidth) && near(height, targetHeight)) ||
    (near(width, targetHeight) && near(height, targetWidth))
  )
}

/** Cover display. Screen size, not the window, so Split View does not look folded. */
const isFoldedCover = () => {
  if (typeof window === 'undefined') {
    return false
  }
  return matchesScreen(
    window.screen.width,
    window.screen.height,
    FOLDED_COVER_SCREEN.width,
    FOLDED_COVER_SCREEN.height,
  )
}

const readingInsets = (insets: SafeAreaInsets): SafeAreaInsets => {
  if (!isFoldedCover()) {
    return insets
  }
  return {
    ...insets,
    top: Math.max(insets.top, FOLDED_TOP_PX),
  }
}

const contentSafeEdges = () => Object.keys(CONTENT_SAFE_VAR) as (keyof SafeAreaInsets)[]

const writeContentSafeArea = (insets: SafeAreaInsets) => {
  const root = document.documentElement
  for (const edge of contentSafeEdges()) {
    root.style.setProperty(CONTENT_SAFE_VAR[edge], `${insets[edge]}px`)
  }
}

const clearContentSafeArea = () => {
  cancelContentSamples()
  contentInsets = { top: 0, right: 0, bottom: 0, left: 0 }
  hasContentSample = false
  sampledWidth = 0
  sampledHeight = 0
  hideSettled = false
  sampleMode = 'shown'
  if (typeof document === 'undefined') {
    return
  }
  const root = document.documentElement
  for (const edge of contentSafeEdges()) {
    root.style.removeProperty(CONTENT_SAFE_VAR[edge])
  }
}

const rememberContentSafeArea = (insets: SafeAreaInsets) => {
  contentInsets = readingInsets(insets)
  hasContentSample = true
  writeContentSafeArea(contentInsets)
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
    rememberContentSafeArea(readSafeAreaInsets())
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
 * Reading-column insets on iPhone Duo only.
 * While the status bar is hidden these follow the live safe area, with a small top floor on the cover.
 * While it is visible they stay put, so showing the bar does not reflow the page.
 * A real window-size change still takes one fresh sample.
 * Other devices drop any inline override and keep the live safe area.
 */
export const syncContentSafeArea = (statusBarHidden: boolean, settled = false) => {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return
  }
  if (!isIphoneDuo()) {
    clearContentSafeArea()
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
