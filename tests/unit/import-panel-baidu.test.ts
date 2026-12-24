import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import ImportPanel from '@/components/bookshelf/ImportPanel.vue'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { resetMobileHistoryStack } from '@/composables'
import { setHostContext } from '@/hostContext'
import type { HostType } from '@foxycape/core/kernal'

const setViewportWidth = (width: number) => {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
  })
}

const clickById = async (id: string) => {
  const node = document.querySelector(`[data-id="${id}"]`)
  expect(node).toBeTruthy()
  const target = node?.querySelector('button') ?? node
  ;(target as HTMLElement).click()
  await nextTick()
}

describe('import panel Baidu Netdisk on a compact screen', () => {
  beforeEach(() => {
    resetMobileHistoryStack()
    setViewportWidth(390)
  })

  afterEach(() => {
    resetMobileHistoryStack()
    setHostContext(undefined as never)
    document.body.innerHTML = ''
  })

  const mountPanel = async (hostType: HostType) => {
    setHostContext({
      baseUrl: 'http://localhost/',
      device: {
        getHostType: () => hostType,
        getDeviceType: () => 'desktop',
      },
      storage: { kv: { get: async () => undefined } },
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
    const pinia = createPinia()
    setActivePinia(pinia)
    const bookshelf = useBookshelfStore()
    const wrapper = mount(ImportPanel, {
      global: { plugins: [pinia] },
      attachTo: document.body,
    })
    bookshelf.openImportPanel()
    await nextTick()
    await flushPromises()
    return wrapper
  }

  it('shows the Baidu support note on the web and hides it in a native shell', async () => {
    const web = await mountPanel('web')
    const note = document.querySelector('[data-id="bookshelf-import-platform-note"]')
    expect(note?.textContent).toContain('Supported on mobile and desktop only')
    const row = document.querySelector('[data-id="bookshelf-import-entry-baidu"]')
    expect(row?.className).toContain('opacity-80')
    await clickById('bookshelf-import-entry-baidu')
    await flushPromises()
    expect(document.querySelector('.keepcape-notice')?.textContent).toContain(
      'Supported on mobile and desktop only',
    )
    expect(document.querySelector('[data-id="bookshelf-baidu-browser"]')).toBeNull()
    web.unmount()

    const native = await mountPanel('native')
    expect(document.querySelector('[data-id="bookshelf-import-platform-note"]')).toBeNull()
    native.unmount()
  })

  it('stays on the Baidu Netdisk browser after choosing Baidu Netdisk', async () => {
    setHostContext({
      baseUrl: 'http://localhost/',
      device: {
        getHostType: () => 'native',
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
    const pinia = createPinia()
    setActivePinia(pinia)
    const bookshelf = useBookshelfStore()
    const wrapper = mount(ImportPanel, {
      global: { plugins: [pinia] },
    })

    bookshelf.openImportPanel()
    await nextTick()
    await clickById('bookshelf-import-entry-baidu')
    await flushPromises()

    expect(document.querySelector('[data-id="bookshelf-baidu-browser"]')).toBeTruthy()
    expect(document.querySelector('[data-id="bookshelf-import-sources"]')).toBeNull()
    expect(document.querySelector('[data-id="bookshelf-import-title"]')).toBeNull()

    wrapper.unmount()
  })
})
