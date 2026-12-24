import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'
import ImportPanel from '@/components/bookshelf/ImportPanel.vue'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { resetMobileHistoryStack } from '@/composables'
import { setHostContext } from '@/hostContext'

const mountPanel = async (os?: string) => {
  setHostContext({
    baseUrl: 'http://localhost/',
    device: {
      getHostType: () => 'native',
      getDeviceType: () => 'mobile',
      ...(os ? { getOS: () => os } : {}),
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

describe('import panel Google Drive', () => {
  afterEach(() => {
    resetMobileHistoryStack()
    setHostContext(undefined as never)
    document.body.innerHTML = ''
  })

  it('hides Google Drive on HarmonyOS and keeps the other cloud drives', async () => {
    const wrapper = await mountPanel('harmonyos')

    expect(document.querySelector('[data-id="bookshelf-import-entry-google"]')).toBeNull()
    expect(document.querySelector('[data-id="bookshelf-import-entry-baidu"]')).toBeTruthy()
    expect(document.querySelector('[data-id="bookshelf-import-entry-dropbox"]')).toBeTruthy()
    expect(document.querySelector('[data-id="bookshelf-import-entry-onedrive-personal"]')).toBeTruthy()

    wrapper.unmount()
  })

  it('shows Google Drive on other systems', async () => {
    const wrapper = await mountPanel('android')

    expect(document.querySelector('[data-id="bookshelf-import-entry-google"]')).toBeTruthy()

    wrapper.unmount()
  })
})
