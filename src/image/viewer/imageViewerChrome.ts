import type { CaptionSide, IAppWindow } from '@/window/IAppWindow'
import { MACOS_TRAFFIC_LIGHT_INSET_PX } from '@/window/macosCaption'

/** Marks a PhotoSwipe root that should keep side arrows visible on a touch-capable desktop. */
export const IMAGE_VIEWER_DESKTOP_ARROWS_CLASS = 'keepcape-pswp--desktop-arrows'

export const IMAGE_VIEWER_CAPTION_INSET_VAR = '--keepcape-caption-inset'
export const IMAGE_VIEWER_CAPTION_INSET_LEFT_VAR = '--keepcape-caption-inset-left'
export const IMAGE_VIEWER_CAPTION_INSET_RIGHT_VAR = '--keepcape-caption-inset-right'

export type ImageViewerArrowVisibilityInput = {
  imageCount: number
  canHover: boolean
}

export type ImageViewerCaptionInsetInput = {
  isMacOs: boolean
  hasNativeWindow: boolean
  isFullscreen: boolean
  captionSide?: CaptionSide
}

export type ImageViewerCaptionPadding = {
  left: number
  right: number
}

export type ImageViewerChromeSource = {
  isMacOs: boolean
  appWindow?: Pick<IAppWindow, 'queryFullscreen' | 'queryCaptionSide' | 'subscribeBoundsChange'>
}

export const shouldShowImageViewerArrows = (input: ImageViewerArrowVisibilityInput) =>
  input.imageCount > 1 && input.canHover

export const resolveImageViewerCaptionInsetPx = (input: ImageViewerCaptionInsetInput) =>
  input.isMacOs && input.hasNativeWindow && !input.isFullscreen
    ? MACOS_TRAFFIC_LIGHT_INSET_PX
    : 0

export const resolveImageViewerCaptionPadding = (
  input: ImageViewerCaptionInsetInput,
): ImageViewerCaptionPadding => {
  const inset = resolveImageViewerCaptionInsetPx(input)
  const onRight = input.captionSide === 'right'
  return {
    left: onRight ? 0 : inset,
    right: onRight ? inset : 0,
  }
}

const hasElementFullscreen = () =>
  typeof document !== 'undefined' && document.fullscreenElement != null

export const readImageViewerCaptionPadding = async (
  source?: ImageViewerChromeSource,
): Promise<ImageViewerCaptionPadding> => {
  if (!source) {
    return { left: 0, right: 0 }
  }
  const appWindow = source.appWindow
  let nativeFullscreen = false
  if (appWindow) {
    try {
      nativeFullscreen = await appWindow.queryFullscreen()
    } catch {
      nativeFullscreen = false
    }
  }
  let captionSide: CaptionSide = 'left'
  if (appWindow) {
    try {
      captionSide = await appWindow.queryCaptionSide()
    } catch {
      captionSide = 'left'
    }
  }
  return resolveImageViewerCaptionPadding({
    isMacOs: source.isMacOs,
    hasNativeWindow: !!appWindow,
    isFullscreen: nativeFullscreen || hasElementFullscreen(),
    captionSide,
  })
}

export const subscribeImageViewerCaptionChanges = (
  onChange: () => void,
  source?: ImageViewerChromeSource,
) => {
  if (typeof document === 'undefined') {
    return () => undefined
  }
  const onFullscreenChange = () => {
    onChange()
  }
  document.addEventListener('fullscreenchange', onFullscreenChange)
  const unsubscribeBounds = source?.appWindow?.subscribeBoundsChange(onChange)
  return () => {
    document.removeEventListener('fullscreenchange', onFullscreenChange)
    unsubscribeBounds?.()
  }
}
