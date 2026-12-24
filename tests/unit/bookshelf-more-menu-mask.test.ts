import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { describe, expect, it } from 'vitest'
import BookshelfMoreMenu from '@/components/bookshelf/BookshelfMoreMenu.vue'
import { useBookshelfStore } from '@/stores/useBookshelfStore'

const mountMenu = () => {
  const pinia = createPinia()
  const wrapper = mount(BookshelfMoreMenu, {
    attachTo: document.body,
    props: {
      isNarrowToolbar: false,
    },
    global: {
      plugins: [pinia],
    },
  })
  return wrapper
}

const mask = () => document.querySelector<HTMLButtonElement>('[data-id="bookshelf-more-mask"]')

describe('BookshelfMoreMenu mask', () => {
  it('covers the shelf while open and closes on click, not on pointerdown', async () => {
    const wrapper = mountMenu()
    await flushPromises()
    await wrapper.get('[data-id="bookshelf-more"]').trigger('click')
    await flushPromises()

    const layer = mask()
    expect(layer).toBeTruthy()
    expect(layer?.className).toContain('fixed')
    expect(layer?.className).toContain('inset-0')
    expect(layer?.className).toContain('z-40')
    expect(document.querySelector('[data-id="bookshelf-more-menu"]')).toBeTruthy()

    layer?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
    await flushPromises()
    expect(mask()).toBeTruthy()
    expect(document.querySelector('[data-id="bookshelf-more-menu"]')).toBeTruthy()

    layer?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await flushPromises()
    expect(mask()).toBeNull()
    wrapper.unmount()
  })

  it('still runs a menu action', async () => {
    const pinia = createPinia()
    const bookshelf = useBookshelfStore(pinia)
    bookshelf.resources = [
      { id: 1, simpleId: 'demo', from: 'local', fileName: 'demo.epub', title: 'Demo' },
    ]
    await bookshelf.loadResources({
      storage: {
        resource: {
          list: async () => [
            { id: 1, simpleId: 'demo', from: 'local', fileName: 'demo.epub', title: 'Demo' },
          ],
        },
        kv: {
          get: async () => null,
          set: async () => undefined,
          getAll: async () => new Map(),
        },
      },
      owner: { getOwnerId: async () => 'guest' },
      events: { on: () => {}, off: () => {}, emit: () => true },
    } as never)
    const wrapper = mount(BookshelfMoreMenu, {
      attachTo: document.body,
      props: {
        isNarrowToolbar: false,
      },
      global: {
        plugins: [pinia],
      },
    })
    await flushPromises()
    await wrapper.get('[data-id="bookshelf-more"]').trigger('click')
    await flushPromises()
    document.querySelector<HTMLElement>('[data-id="bookshelf-sort"]')?.click()
    await flushPromises()
    expect(document.querySelector('[data-id="bookshelf-sort-menu"]')).toBeTruthy()
    expect(mask()).toBeTruthy()
    wrapper.unmount()
  })
})
