import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import SettingSlider from '@/components/reader-chrome/settings/SettingSlider.vue'

const sliderSource = readFileSync(
  resolve(import.meta.dirname, '../../src/components/reader-chrome/settings/SettingSlider.vue'),
  'utf8',
)

const trackRect = {
  x: 100,
  y: 0,
  top: 0,
  left: 100,
  right: 300,
  bottom: 14,
  width: 200,
  height: 14,
  toJSON: () => ({}),
} satisfies DOMRect

const mountSlider = (dir: 'ltr' | 'rtl', modelValue = 50) => {
  const host = document.createElement('div')
  host.dir = dir
  document.body.append(host)

  const wrapper = mount(SettingSlider, {
    props: {
      label: 'Size',
      min: 0,
      max: 100,
      step: 1,
      defaultValue: 50,
      defaultLabel: 'Default',
      modelValue,
      'onUpdate:modelValue': (value: number) => {
        void wrapper.setProps({ modelValue: value })
      },
    },
    attachTo: host,
  })

  const track = wrapper.get('[role="slider"]').element.parentElement
  if (!track) {
    throw new Error('slider track is missing')
  }
  track.getBoundingClientRect = () => trackRect

  return { wrapper, host, track }
}

describe('SettingSlider follows text direction', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  const clickTrack = async (track: HTMLElement, clientX: number) => {
    track.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX }))
    await nextTick()
  }

  it('maps clicks from inline-start in RTL and inline-end in LTR', async () => {
    const rtl = mountSlider('rtl')
    expect(getComputedStyle(rtl.track).direction).toBe('rtl')

    await clickTrack(rtl.track, 300)
    expect(rtl.wrapper.props('modelValue')).toBe(0)

    await clickTrack(rtl.track, 100)
    expect(rtl.wrapper.props('modelValue')).toBe(100)
    rtl.wrapper.unmount()

    const ltr = mountSlider('ltr')
    expect(getComputedStyle(ltr.track).direction).toBe('ltr')

    await clickTrack(ltr.track, 100)
    expect(ltr.wrapper.props('modelValue')).toBe(0)

    await clickTrack(ltr.track, 300)
    expect(ltr.wrapper.props('modelValue')).toBe(100)
    ltr.wrapper.unmount()
  })

  it('positions the thumb and default mark with inset-inline-start', () => {
    const { wrapper } = mountSlider('rtl', 20)
    const thumb = wrapper.get('[role="slider"]')
    const mark = wrapper.get('.setting-slider-mark')

    expect(thumb.element.style.insetInlineStart).toContain('calc(')
    expect(mark.element.style.insetInlineStart).toContain('calc(')
    wrapper.unmount()
  })

  it('centers the visible thumb with physical left/top', () => {
    expect(sliderSource).toContain('.setting-slider-thumb::after')
    expect(sliderSource).toMatch(/\.setting-slider-thumb::after\s*\{[^}]*\btop:\s*50%;/)
    expect(sliderSource).toMatch(/\.setting-slider-thumb::after\s*\{[^}]*\bleft:\s*50%;/)
    expect(sliderSource).not.toMatch(/\.setting-slider-thumb::after\s*\{[^}]*inset-inline-start:\s*50%/)
    expect(sliderSource).toMatch(/\.setting-slider-track\[dir='rtl'\] \.setting-slider-fill/)
    expect(sliderSource).toMatch(/right:\s*0/)
  })
})
