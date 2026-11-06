import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { describe, expect, it } from 'vitest'
import { resetMobileHistoryStack } from '@/composables'
import SettingSelect from '@/components/ui/setting-select/SettingSelect.vue'

const options = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

const mountSelect = (attachTo: HTMLElement) => {
  return mount(SettingSelect, {
    props: {
      label: 'Theme',
      modelValue: 'light',
      options,
    },
    slots: {
      icon: '<span data-id="theme-icon">icon</span>',
    },
    attachTo,
  })
}

describe('SettingSelect', () => {
  it('opens the inline menu when the label is clicked', async () => {
    resetMobileHistoryStack()
    const host = document.createElement('div')
    document.body.appendChild(host)
    const wrapper = mountSelect(host)

    await wrapper.get('[data-id="theme-icon"]').trigger('click')
    await flushPromises()
    await nextTick()

    const menu = document.querySelector<HTMLElement>('[data-id="app-select-dark"]')
    expect(menu).toBeTruthy()
    expect(menu?.closest('[data-reader-overlay]')).toBeNull()
    expect(host.contains(menu)).toBe(true)

    menu?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['dark'])
    expect(document.querySelector('[data-id="app-select-dark"]')).toBeNull()

    wrapper.unmount()
    host.remove()
  })

  it('teleports the menu into the reader root', async () => {
    resetMobileHistoryStack()
    const root = document.createElement('div')
    root.setAttribute('data-reader-theme', 'paper')
    root.style.overflow = 'hidden'
    document.body.appendChild(root)
    const wrapper = mountSelect(root)

    await wrapper.get('button').trigger('click')
    await flushPromises()
    await nextTick()

    const menu = document.querySelector<HTMLElement>('[data-reader-overlay]')
    expect(menu).toBeTruthy()
    expect(root.contains(menu)).toBe(true)
    expect(wrapper.element.contains(menu)).toBe(false)
    expect(menu?.querySelector('[data-id="app-select-dark"]')).toBeTruthy()

    wrapper.unmount()
    root.remove()
  })
})
