import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { nextTick } from 'vue'
import { describe, expect, it } from 'vitest'
import BookshelfSettingsPanel from '@/bookshelf/BookshelfSettingsPanel.vue'
import { useBookshelfStore } from '@/bookshelf/useBookshelfStore'

const itemClass = 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-sm'

const mountPanel = (isNarrowToolbar = false) => {
  const pinia = createPinia()
  const wrapper = mount(BookshelfSettingsPanel, {
    attachTo: document.body,
    props: {
      itemClass,
      isNarrowToolbar,
    },
    global: {
      plugins: [pinia],
    },
  })
  return { wrapper, bookshelf: useBookshelfStore() }
}

describe('BookshelfSettingsPanel', () => {
  it('shows auto multi-column when list layout is on a wide shelf', async () => {
    const { wrapper, bookshelf } = mountPanel(false)
    await flushPromises()
    expect(wrapper.find('[data-id="bookshelf-list-multi-column-switch"]').exists()).toBe(false)
    bookshelf.setDisplayMode('list')
    await nextTick()
    expect(wrapper.find('[data-id="bookshelf-list-multi-column-switch"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('hides auto multi-column on a narrow shelf even in list layout', async () => {
    const { wrapper, bookshelf } = mountPanel(true)
    await flushPromises()
    bookshelf.setDisplayMode('list')
    await nextTick()
    expect(wrapper.find('[data-id="bookshelf-list-multi-column-switch"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Auto multi-column by width')
    wrapper.unmount()
  })
})
