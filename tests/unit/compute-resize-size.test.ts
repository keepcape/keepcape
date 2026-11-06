import { describe, expect, it } from 'vitest'
import { computeResizeSize } from '@/image/computeResizeSize'

describe('computeResizeSize', () => {
  it('fits the image inside the target box', () => {
    expect(computeResizeSize(1000, 500, 250, 250)).toEqual({ width: 250, height: 125 })
    expect(computeResizeSize(500, 1000, 250, 250)).toEqual({ width: 125, height: 250 })
  })

  it('uses the short target side as the minimum when the source is large enough', () => {
    expect(computeResizeSize(1000, 400, 250, 250, true)).toEqual({ width: 625, height: 250 })
    expect(computeResizeSize(400, 1000, 250, 250, true)).toEqual({ width: 250, height: 625 })
  })

  it('does not force a min side when the source is smaller than the target', () => {
    expect(computeResizeSize(200, 100, 250, 250, true)).toEqual({ width: 250, height: 125 })
  })
})
