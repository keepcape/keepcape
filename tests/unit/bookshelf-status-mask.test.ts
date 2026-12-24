import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { describe, expect, it } from 'vitest'
import BookshelfStats from '@/components/bookshelf/BookshelfStats.vue'

const mountStats = (inMenu = false) => {
  const pinia = createPinia()
  return mount(BookshelfStats, {
    attachTo: document.body,
    props: { inMenu },
    global: {
      plugins: [pinia],
    },
  })
}

const mask = () => document.querySelector<HTMLButtonElement>('[data-id="bookshelf-status-mask"]')

describe('BookshelfStats mask', () => {
  it('covers the shelf while open and closes on click, not on pointerdown', async () => {
    const wrapper = mountStats()
    await flushPromises()
    await wrapper.get('[data-id="bookshelf-stat-current"]').trigger('click')
    await flushPromises()

    const layer = mask()
    expect(layer).toBeTruthy()
    expect(layer?.className).toContain('fixed')
    expect(layer?.className).toContain('inset-0')
    expect(layer?.className).toContain('z-40')
    expect(document.querySelector('[data-id="bookshelf-status-menu"]')).toBeTruthy()

    layer?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
    await flushPromises()
    expect(mask()).toBeTruthy()
    expect(document.querySelector('[data-id="bookshelf-status-menu"]')).toBeTruthy()

    layer?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await flushPromises()
    expect(mask()).toBeNull()
    wrapper.unmount()
  })

  it('stays off while the filter list is inside another menu', async () => {
    const wrapper = mountStats(true)
    await flushPromises()
    await wrapper.get('[data-id="bookshelf-stat-current"]').trigger('click')
    await flushPromises()

    expect(mask()).toBeNull()
    expect(document.querySelector('[data-id="bookshelf-status-menu"]')).toBeTruthy()
    wrapper.unmount()
  })
})
