import { describe, expect, it } from 'vitest'
import type { Reader } from '@foxycape/core/kernal'
import { canUseHoverFlipButtons } from '@/components/reader-chrome/composables/useFlipPageButtons'
import { canShowFlipButtons } from '@/components/reader-chrome/composables/useReaderClick'

const asReader = (renderer: unknown) =>
  ({ getRenderer: () => renderer }) as unknown as Reader

describe('canShowFlipButtons', () => {
  it('does not show flip buttons for PDF scroll mode', () => {
    const renderer = {
      getPageView: () => undefined,
      layout: { scrollMode: 'vertical' },
    }
    expect(canShowFlipButtons(asReader(renderer))).toBe(false)
  })

  it('shows flip buttons only in HTML page-flip mode', () => {
    const container = document.createElement('div')
    container.classList.add('layout-page-horizontal-tb-ltr')
    expect(
      canShowFlipButtons(
        asReader({
          styleProvider: {},
          layout: {},
          getRendererContainer: () => container,
        }),
      ),
    ).toBe(true)
  })

  it('hides flip buttons in HTML scroll mode', () => {
    const container = document.createElement('div')
    expect(
      canShowFlipButtons(
        asReader({
          styleProvider: {},
          layout: {},
          getRendererContainer: () => container,
        }),
      ),
    ).toBe(false)
  })
})

describe('canUseHoverFlipButtons', () => {
  it('allows hover flip buttons only on desktop hover chrome', () => {
    expect(
      canUseHoverFlipButtons({ isTouchUi: false, isCompact: false, canHover: true }),
    ).toBe(true)
  })

  it('hides hover flip buttons on touch screens', () => {
    expect(
      canUseHoverFlipButtons({ isTouchUi: true, isCompact: false, canHover: true }),
    ).toBe(false)
  })

  it('hides hover flip buttons in compact chrome', () => {
    expect(
      canUseHoverFlipButtons({ isTouchUi: false, isCompact: true, canHover: true }),
    ).toBe(false)
  })

  it('hides hover flip buttons when the device cannot hover', () => {
    expect(
      canUseHoverFlipButtons({ isTouchUi: false, isCompact: false, canHover: false }),
    ).toBe(false)
  })
})
