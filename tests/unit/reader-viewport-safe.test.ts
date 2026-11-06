import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import FlipPageButtons from '@/components/reader-chrome/FlipPageButtons.vue'
import ReaderViewport from '@/components/reader-viewport/ReaderViewport.vue'

describe('reader landscape safe insets', () => {
  it('insets the reading host on the physical left and right', () => {
    const wrapper = mount(ReaderViewport)
    const classes = wrapper.get('[data-id="reader-root"]').classes()
    expect(classes).toContain('ps-safe-l')
    expect(classes).toContain('pe-safe-r')
    wrapper.unmount()
  })

  it('keeps flip buttons outside the camera safe insets', () => {
    const wrapper = mount(FlipPageButtons, {
      props: {
        showPrevious: true,
        showNext: true,
        canPrevious: true,
        canNext: true,
      },
    })
    const buttons = wrapper.findAll('button')
    expect(buttons[0]?.classes().join(' ')).toContain('left-[max(0.25rem,var(--safe-l))]')
    expect(buttons[1]?.classes().join(' ')).toContain('right-[max(0.25rem,var(--safe-r))]')
    wrapper.unmount()
  })
})
