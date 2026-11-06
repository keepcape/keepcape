import { describe, expect, it } from 'vitest'
import { computePdfCoverScale } from '@/mediaTypes/pdf/fileParser/PdfImageBuilder'

describe('computePdfCoverScale', () => {
  it('meets the short side for a portrait page', () => {
    const scale = computePdfCoverScale(595, 842, 250, 250)
    expect(595 * scale).toBeCloseTo(250)
    expect(842 * scale).toBeGreaterThanOrEqual(250)
  })

  it('meets the short side for a landscape page', () => {
    const scale = computePdfCoverScale(842, 595, 250, 250)
    expect(595 * scale).toBeCloseTo(250)
    expect(842 * scale).toBeGreaterThanOrEqual(250)
  })

  it('upsizes a small page so both sides still meet the minimum', () => {
    const scale = computePdfCoverScale(100, 80, 250, 250)
    expect(80 * scale).toBeCloseTo(250)
    expect(100 * scale).toBeGreaterThanOrEqual(250)
  })

  it('uses default max width 1200 and max height 250', () => {
    const scale = computePdfCoverScale(595, 842)
    expect(595 * scale).toBeCloseTo(1200)
    expect(842 * scale).toBeGreaterThanOrEqual(250)
  })
})
