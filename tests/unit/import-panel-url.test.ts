import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import ImportPanel from '@/components/bookshelf/ImportPanel.vue'
import { formatCatalogExtensions } from '@/mediaTypes/formatCatalog'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { resetMobileHistoryStack } from '@/composables'
import { setHostContext } from '@/hostContext'

const setViewportWidth = (width: number) => {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
  })
}

const clickById = async (id: string) => {
  const node = document.querySelector(`[data-id="${id}"]`)
  expect(node).toBeTruthy()
  const target = node instanceof HTMLElement ? (node.querySelector('button') ?? node) : node
  ;(target as HTMLElement).click()
  await nextTick()
}

const setInput = async (id: string, value: string) => {
  const input = document.querySelector(`[data-id="${id}"]`)
  expect(input).toBeInstanceOf(HTMLInputElement)
  const field = input as HTMLInputElement
  field.value = value
  field.dispatchEvent(new Event('input'))
  await nextTick()
}

describe('import panel URL form', () => {
  beforeEach(() => {
    resetMobileHistoryStack()
    setViewportWidth(390)
    setHostContext({
      baseUrl: 'http://localhost/',
      device: {
        getHostType: () => 'web',
        getDeviceType: () => 'desktop',
      },
      services: {
        netdiskCredentials: {
          readAccessToken: async () => '',
          remove: async () => false,
        },
        googleDrive: {},
        collectedImage: {},
        saveImage: {},
      },
    } as never)
  })

  afterEach(() => {
    resetMobileHistoryStack()
    setHostContext(undefined as never)
    document.body.innerHTML = ''
  })

  it('adds and removes link rows, and asks for a suffix when the link has none', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const bookshelf = useBookshelfStore()
    const wrapper = mount(ImportPanel, {
      global: { plugins: [pinia] },
      attachTo: document.body,
    })

    bookshelf.openImportPanel()
    await nextTick()
    await clickById('bookshelf-import-url')
    await flushPromises()

    expect(document.querySelector('[data-id="bookshelf-import-url-form"]')).toBeTruthy()
    expect(document.querySelector('[data-id="bookshelf-import-sources"]')).toBeNull()
    expect(document.querySelector('[data-id="bookshelf-import-url-input-0"]')).toBeTruthy()
    expect(document.querySelector('[data-id="bookshelf-import-url-input-1"]')).toBeNull()

    await clickById('bookshelf-import-url-add')
    expect(document.querySelector('[data-id="bookshelf-import-url-input-1"]')).toBeTruthy()

    await clickById('bookshelf-import-url-remove-1')
    expect(document.querySelector('[data-id="bookshelf-import-url-input-1"]')).toBeNull()
    expect(document.querySelector('[data-id="bookshelf-import-url-input-0"]')).toBeTruthy()
    expect(document.querySelector('[data-id="bookshelf-import-url-remove-0"]')).toBeNull()

    await setInput('bookshelf-import-url-input-0', 'https://example.com/download')
    const extension = document.querySelector(
      '[data-id="bookshelf-import-url-extension-0"]',
    ) as HTMLSelectElement | null
    expect(extension).toBeTruthy()
    const options = [...(extension?.options ?? [])].map((option) => option.value).filter(Boolean)
    expect(options).toEqual(formatCatalogExtensions())

    await setInput('bookshelf-import-url-input-0', 'https://example.com/book.epub?token=1')
    expect(document.querySelector('[data-id="bookshelf-import-url-extension-0"]')).toBeNull()

    await clickById('bookshelf-import-url-back')
    await flushPromises()
    expect(document.querySelector('[data-id="bookshelf-import-url-form"]')).toBeNull()
    expect(document.querySelector('[data-id="bookshelf-import-sources"]')).toBeTruthy()

    wrapper.unmount()
  })
})
