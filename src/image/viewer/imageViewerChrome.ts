import { getHostContext, hasHostContext } from '@/hostContext'
import { MACOS_TRAFFIC_LIGHT_INSET_PX } from '@/window/macosCaption'

/** Marks a PhotoSwipe root that should keep side arrows visible on a touch-capable desktop. */
export const IMAGE_VIEWER_DESKTOP_ARROWS_CLASS = 'keepcape-pswp--desktop-arrows'

export const IMAGE_VIEWER_CAPTION_INSET_VAR = '--keepcape-caption-inset'

export type ImageViewerArrowVisibilityInput = {
  imageCount: number
  canHover: boolean
}

export type ImageViewerCaptionInsetInput = {
  isMacOs: boolean
  hasNativeWindow: boolean
  isFullscreen: boolean
}

export const shouldShowImageViewerArrows = (input: ImageViewerArrowVisibilityInput) =>
  input.imageCount > 1 && input.canHover

export const resolveImageViewerCaptionInsetPx = (input: ImageViewerCaptionInsetInput) =>
  input.isMacOs && input.hasNativeWindow && !input.isFullscreen
    ? MACOS_TRAFFIC_LIGHT_INSET_PX
    : 0

const hasElementFullscreen = () =>
  typeof document !== 'undefined' && document.fullscreenElement != null

export const readImageViewerCaptionInsetPx = async () => {
  if (!hasHostContext()) {
    return 0
  }
  const host = getHostContext()
  const appWindow = host.appWindow
  let nativeFullscreen = false
  if (appWindow) {
    try {
      nativeFullscreen = await appWindow.queryFullscreen()
    } catch {
      nativeFullscreen = false
    }
  }
  return resolveImageViewerCaptionInsetPx({
    isMacOs: host.device.getOS(true) === 'macos',
    hasNativeWindow: !!appWindow,
    isFullscreen: nativeFullscreen || hasElementFullscreen(),
  })
}

export const subscribeImageViewerCaptionChanges = (onChange: () => void) => {
  if (typeof document === 'undefined') {
    return () => undefined
  }
  const onFullscreenChange = () => {
    onChange()
  }
  document.addEventListener('fullscreenchange', onFullscreenChange)
  const unsubscribeBounds = hasHostContext()
    ? getHostContext().appWindow?.subscribeBoundsChange(onChange)
    : undefined
  return () => {
    document.removeEventListener('fullscreenchange', onFullscreenChange)
    unsubscribeBounds?.()
  }
}
