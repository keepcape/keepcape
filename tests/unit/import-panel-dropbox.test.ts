import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import ImportPanel from '@/bookshelf/ImportPanel.vue'
import { useBookshelfStore } from '@/bookshelf/useBookshelfStore'
import { resetMobileHistoryStack } from '@/composables'

const setViewportWidth = (width: number) => {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
  })
}

const clickById = async (id: string) => {
  const node = document.querySelector(`[data-id="${id}"]`)
  expect(node).toBeTruthy()
  ;(node as HTMLElement).click()
  await nextTick()
}

describe('import panel Dropbox on a compact screen', () => {
  beforeEach(() => {
    resetMobileHistoryStack()
    setViewportWidth(390)
  })

  afterEach(() => {
    resetMobileHistoryStack()
    document.body.innerHTML = ''
  })

  it('stays on the Dropbox browser after choosing Dropbox', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const bookshelf = useBookshelfStore()
    const wrapper = mount(ImportPanel, {
      global: { plugins: [pinia] },
    })

    bookshelf.openImportPanel()
    await nextTick()
    await clickById('bookshelf-import-entry-dropbox')
    await flushPromises()

    expect(document.querySelector('[data-id="bookshelf-dropbox-browser"]')).toBeTruthy()
    expect(document.querySelector('[data-id="bookshelf-import-sources"]')).toBeNull()
    expect(document.querySelector('[data-id="bookshelf-import-title"]')).toBeNull()

    wrapper.unmount()
  })
})
