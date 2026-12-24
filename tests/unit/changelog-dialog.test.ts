import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppConstants } from '@/AppConstants'
import { useHomeShellStore, useWorkspaceStore } from '@/stores'
import ChangelogDialog from '@/components/updater/ChangelogDialog.vue'
import { UPGRADE_POPUP_DELAY_MS } from '@/updater/upgradeLog'

const loadUnread = vi.fn()
const loadLatest = vi.fn()
const confirmCurrentVersion = vi.fn()
const needsUnreadPopup = vi.fn(() => true)
const hasHost = vi.fn(() => true)
const packageHref = vi.fn(async () => '')
const openUrl = vi.fn()
const initialLogs = [
  { version: '1.0.0', contents: 'Added search\nhttps://github.com/foxycape/core/issues/1' },
]
const logs = ref(initialLogs.map((item) => ({ ...item })))

vi.mock('@/i18n', () => ({
  useLocale: () => ({
    t: (_key: string, fallback: string, named?: { version?: string }) =>
      named?.version ? fallback.replace('{version}', named.version) : fallback,
    language: ref('en-US'),
  }),
}))

vi.mock('@/hostContext', () => ({
  hasHostContext: () => hasHost(),
  getHostContext: () => ({
    resolveAppPackageHref: () => packageHref(),
    urlOpener: { openUrl },
    apiClient: {},
    httpClient: {},
    storage: {},
    account: {},
    aiQuota: {},
    locale: {},
    events: { emit: () => true },
    services: {
      userSession: { isLoggedIn: () => false },
      llm: {
        complete: async () => {
          throw new Error('LLM is not available in tests')
        },
        cancel: async () => undefined,
        cancelAll: async () => undefined,
        resolveModel: async () => ({ platformId: '', model: '', capability: 'text' }),
      },
      modelProvider: {
        getInuseModel: async () => ({ platformId: '', model: '', modelLabel: '' }),
      },
    },
  }),
}))

vi.mock('@/components/updater/useUpgradeLog', () => ({
  useUpgradeLog: () => ({
    logs,
    isLoading: ref(false),
    loadLatest,
    loadUnread,
    confirmCurrentVersion,
    needsUnreadPopup,
  }),
}))

const mountDialog = () => {
  const pinia = createPinia()
  setActivePinia(pinia)
  const wrapper = mount(ChangelogDialog, {
    global: {
      plugins: [pinia],
    },
  })
  return { wrapper, homeShell: useHomeShellStore(pinia), workspace: useWorkspaceStore(pinia) }
}

describe('ChangelogDialog', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    logs.value = initialLogs.map((item) => ({ ...item }))
    loadUnread.mockResolvedValue(logs.value)
    loadLatest.mockResolvedValue(logs.value)
    packageHref.mockResolvedValue('')
    needsUnreadPopup.mockReturnValue(true)
    hasHost.mockReturnValue(true)
  })

  afterEach(() => {
    vi.useRealTimers()
    loadUnread.mockReset()
    loadLatest.mockReset()
    confirmCurrentVersion.mockReset()
    needsUnreadPopup.mockReset()
    hasHost.mockReset()
    packageHref.mockReset()
    openUrl.mockReset()
  })

  it('pops unread logs on the home view after the startup delay', async () => {
    const { wrapper, homeShell } = mountDialog()
    expect(wrapper.find('[data-id="app-changelog-dialog"]').exists()).toBe(false)
    await nextTick()
    await vi.advanceTimersByTimeAsync(UPGRADE_POPUP_DELAY_MS)
    await flushPromises()
    expect(loadUnread).toHaveBeenCalled()
    expect(homeShell.isChangelogOpen).toBe(true)
    expect(document.querySelector('[data-id="app-changelog-dialog"]')).toBeTruthy()
    expect(document.querySelector('[data-id="changelog-request-feature"]')).toBeTruthy()
    expect(document.querySelector('[data-id="app-changelog-dialog"]')?.textContent).toContain(
      'Added search',
    )
  })

  it('does not pop while the reading workspace is open', async () => {
    const { wrapper, workspace, homeShell } = mountDialog()
    workspace.showWorkspace()
    await nextTick()
    await vi.advanceTimersByTimeAsync(UPGRADE_POPUP_DELAY_MS)
    await flushPromises()
    expect(loadUnread).not.toHaveBeenCalled()
    expect(homeShell.isChangelogOpen).toBe(false)
    expect(wrapper.find('[data-id="app-changelog-dialog"]').exists()).toBe(false)
  })

  it('confirms the current version when the dialog is closed', async () => {
    const { wrapper } = mountDialog()
    await nextTick()
    await vi.advanceTimersByTimeAsync(UPGRADE_POPUP_DELAY_MS)
    await flushPromises()
    document.querySelector<HTMLButtonElement>('[data-id="app-changelog-got-it"]')?.click()
    await nextTick()
    expect(confirmCurrentVersion).toHaveBeenCalled()
    expect(document.querySelector('[data-id="app-changelog-dialog"]')).toBeNull()
  })

  it('opens the package href when the download button is clicked', async () => {
    const href = 'https://example.com/keepcape.deb'
    const newer = [
      { version: '8.0.0', contents: 'Older linux package' },
      { version: '9.9.9', contents: 'Linux package' },
    ]
    packageHref.mockResolvedValue(href)
    loadLatest.mockResolvedValue(newer)
    logs.value = newer
    mountDialog()
    await nextTick()
    await vi.advanceTimersByTimeAsync(UPGRADE_POPUP_DELAY_MS)
    await flushPromises()
    const newest = document.querySelector('[data-id="changelog-item-9.9.9"]')
    const itemButton = newest?.querySelector<HTMLButtonElement>('[data-id="changelog-item-download"]')
    expect(document.querySelector('[data-id="app-changelog-download"]')).toBeNull()
    expect(itemButton).toBeTruthy()
    expect(
      document.querySelector('[data-id="changelog-item-8.0.0"] [data-id="changelog-item-download"]'),
    ).toBeNull()
    itemButton?.click()
    expect(openUrl).toHaveBeenCalledTimes(1)
    expect(openUrl).toHaveBeenCalledWith(href)
  })

  it('hides the list download button when the local version is not older', async () => {
    const current = [{ version: AppConstants.version, contents: 'Already installed' }]
    packageHref.mockResolvedValue('https://example.com/keepcape.deb')
    loadLatest.mockResolvedValue(current)
    loadUnread.mockResolvedValue(current)
    logs.value = current
    mountDialog()
    await nextTick()
    await vi.advanceTimersByTimeAsync(UPGRADE_POPUP_DELAY_MS)
    await flushPromises()
    expect(document.querySelector('[data-id="app-changelog-dialog"]')?.textContent).toContain(
      'Already installed',
    )
    expect(document.querySelector('[data-id="changelog-item-download"]')).toBeNull()
  })
})
