import { describe, expect, it } from 'vitest'
import { MACOS_TRAFFIC_LIGHT_INSET_PX } from '@/window/macosCaption'
import {
  resolveImageViewerCaptionInsetPx,
  resolveImageViewerCaptionPadding,
  shouldShowImageViewerArrows,
} from '@/image/viewer/imageViewerChrome'

describe('shouldShowImageViewerArrows', () => {
  it('shows arrows when more than one image can be hovered', () => {
    expect(shouldShowImageViewerArrows({ imageCount: 2, canHover: true })).toBe(true)
  })

  it('hides arrows for a single image', () => {
    expect(shouldShowImageViewerArrows({ imageCount: 1, canHover: true })).toBe(false)
  })

  it('hides arrows when the device cannot hover', () => {
    expect(shouldShowImageViewerArrows({ imageCount: 3, canHover: false })).toBe(false)
  })
})

describe('resolveImageViewerCaptionInsetPx', () => {
  it('reserves the traffic-light inset on macOS outside fullscreen', () => {
    expect(
      resolveImageViewerCaptionInsetPx({
        isMacOs: true,
        hasNativeWindow: true,
        isFullscreen: false,
      }),
    ).toBe(MACOS_TRAFFIC_LIGHT_INSET_PX)
  })

  it('drops the inset while fullscreen', () => {
    expect(
      resolveImageViewerCaptionInsetPx({
        isMacOs: true,
        hasNativeWindow: true,
        isFullscreen: true,
      }),
    ).toBe(0)
  })

  it('drops the inset when the host is not macOS', () => {
    expect(
      resolveImageViewerCaptionInsetPx({
        isMacOs: false,
        hasNativeWindow: true,
        isFullscreen: false,
      }),
    ).toBe(0)
  })

  it('keeps the inset on the left unless the system title bar is right to left', () => {
    expect(
      resolveImageViewerCaptionPadding({
        isMacOs: true,
        hasNativeWindow: true,
        isFullscreen: false,
        captionSide: 'left',
      }),
    ).toEqual({ left: MACOS_TRAFFIC_LIGHT_INSET_PX, right: 0 })
    expect(
      resolveImageViewerCaptionPadding({
        isMacOs: true,
        hasNativeWindow: true,
        isFullscreen: false,
        captionSide: 'right',
      }),
    ).toEqual({ left: 0, right: MACOS_TRAFFIC_LIGHT_INSET_PX })
  })

  it('drops the inset when there is no native window', () => {
    expect(
      resolveImageViewerCaptionInsetPx({
        isMacOs: true,
        hasNativeWindow: false,
        isFullscreen: false,
      }),
    ).toBe(0)
  })
})
