import { describe, expect, it } from 'vitest'
import {
  collectNearbyPdfText,
  composeImageAskContext,
} from '@/image/askAi/imageAskContext'

describe('composeImageAskContext', () => {
  it('returns nearby text when alt and caption are empty', () => {
    expect(composeImageAskContext({ nearbyText: 'before … after', alt: '  ', caption: '' })).toBe(
      'before … after',
    )
  })

  it('prepends alt and caption that are not already in the nearby text', () => {
    expect(
      composeImageAskContext({
        nearbyText: 'The river widened.',
        alt: 'A stone bridge',
        caption: 'Figure 2. The bridge at dusk',
      }),
    ).toBe('A stone bridge\nFigure 2. The bridge at dusk\nThe river widened.')
  })

  it('does not repeat a caption already present in the nearby text', () => {
    expect(
      composeImageAskContext({
        nearbyText: 'Figure 2. The bridge at dusk\n…\nThe river widened.',
        alt: '',
        caption: 'Figure 2. The bridge at dusk',
      }),
    ).toBe('Figure 2. The bridge at dusk\n…\nThe river widened.')
  })

  it('returns an empty string when there is no nearby text, alt, or caption', () => {
    expect(composeImageAskContext({})).toBe('')
  })
})

describe('collectNearbyPdfText', () => {
  it('keeps text that overlaps the image band, in reading order', () => {
    const text = collectNearbyPdfText(
      [
        { text: 'below', x: 10, y: 400, height: 12 },
        { text: 'right', x: 80, y: 140, height: 12 },
        { text: 'left', x: 10, y: 140, height: 12 },
        { text: 'far above', x: 10, y: 10, height: 12 },
      ],
      { y: 120, height: 80 },
      40,
    )
    expect(text).toBe('left right')
  })

  it('returns an empty string when no text is near the image', () => {
    expect(
      collectNearbyPdfText([{ text: 'footer', x: 0, y: 900, height: 10 }], { y: 40, height: 20 }),
    ).toBe('')
  })
})
