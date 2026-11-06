import { describe, expect, it } from 'vitest'
import {
  applyAvatarCropScale,
  clampAvatarCropOffset,
  computeAvatarCropRect,
  computeCoverScale,
  createCoverTransform,
} from '@/user-center/cropAvatarImage'

describe('cropAvatarImage', () => {
  it('covers the box with the shorter image side', () => {
    expect(computeCoverScale(800, 400, 200)).toBe(0.5)
    expect(computeCoverScale(400, 800, 200)).toBe(0.5)
    expect(computeCoverScale(100, 100, 200)).toBe(2)
  })

  it('centers a cover-fit image inside the crop box', () => {
    expect(createCoverTransform(800, 400, 200)).toEqual({
      scale: 0.5,
      offsetX: -100,
      offsetY: 0,
    })
    expect(createCoverTransform(400, 800, 200)).toEqual({
      scale: 0.5,
      offsetX: 0,
      offsetY: -100,
    })
  })

  it('keeps the image covering the crop box when panning', () => {
    expect(clampAvatarCropOffset(-1000, -4, 800, 400, 0.5, 200)).toEqual({
      offsetX: -200,
      offsetY: 0,
    })
  })

  it('maps the crop box back to source pixels', () => {
    expect(
      computeAvatarCropRect(800, 400, { scale: 0.5, offsetX: -100, offsetY: 0 }, 200),
    ).toEqual({ x: 200, y: 0, size: 400 })
  })

  it('zooms around the crop center without exposing empty space', () => {
    const next = applyAvatarCropScale(
      { scale: 0.5, offsetX: -100, offsetY: 0 },
      1,
      800,
      400,
      200,
    )
    expect(next.scale).toBe(1)
    expect(next.offsetX).toBe(-300)
    expect(next.offsetY).toBe(-100)
    expect(computeAvatarCropRect(800, 400, next, 200)).toEqual({ x: 300, y: 100, size: 200 })
  })
})
