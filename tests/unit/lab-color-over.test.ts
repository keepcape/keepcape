import { describe, expect, it } from 'vitest'
import { LabColor } from '@/mediaTypes/pdf/color/LabColor'

const channel = (color: LabColor, index: number) => color.rgb[index] ?? 0

describe('LabColor.over', () => {
  it('composites white at 0.76 over the dark page background', () => {
    const background = new LabColor('#020202')
    const foreground = new LabColor('rgba(255,255,255,0.76)')
    const mixed = foreground.over(background)
    const under = 2 / 255
    const expected = 0.76 + under * 0.24
    expect(channel(mixed, 0)).toBeCloseTo(expected, 6)
    expect(channel(mixed, 1)).toBeCloseTo(expected, 6)
    expect(channel(mixed, 2)).toBeCloseTo(expected, 6)
    expect(mixed.alpha).toBe(1)
    expect(mixed.toHex()).toBe('#c2c2c2')
  })

  it('returns an opaque color unchanged', () => {
    const background = new LabColor('#020202')
    const foreground = new LabColor('#ffffff')
    expect(foreground.over(background)).toBe(foreground)
  })

  it('returns the background when the foreground is fully transparent', () => {
    const background = new LabColor('#020202')
    const foreground = new LabColor('rgba(255,255,255,0)')
    expect(foreground.over(background)).toBe(background)
  })
})
