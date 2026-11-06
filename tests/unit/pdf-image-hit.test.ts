import { describe, expect, it } from 'vitest'
import type { ImageDescriptor } from '@foxycape/core/kernal'
import {
  canvasCssScale,
  isFullPageInternalImage,
  toCssImageBox,
} from '@/mediaTypes/pdf/image/pdfInternalImageUtils'

describe('canvasCssScale', () => {
  it('uses the canvas backing store instead of devicePixelRatio', () => {
    const canvas = {
      width: 1000,
      height: 500,
      getBoundingClientRect: () => ({ width: 400, height: 200 }),
    }
    expect(canvasCssScale(canvas)).toEqual({ scaleX: 2.5, scaleY: 2.5 })
  })

  it('maps backing-store image boxes into css pixels', () => {
    const box = toCssImageBox(250, 100, 500, 200, 2.5, 2.5)
    expect(box).toEqual({ x: 100, y: 40, width: 200, height: 80 })
  })

  it('treats a capped canvas image as full page using the canvas scale', () => {
    const image = { scaledWidth: 1000, scaledHeight: 500 } as ImageDescriptor
    expect(isFullPageInternalImage(image, 400, 200, { scaleX: 2.5, scaleY: 2.5 })).toBe(true)
    expect(isFullPageInternalImage(image, 400, 200, { scaleX: 1, scaleY: 1 })).toBe(false)
  })
})
