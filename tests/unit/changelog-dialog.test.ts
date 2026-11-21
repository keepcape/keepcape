import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useHomeShellStore, useWorkspaceStore } from '@/stores'
import ChangelogDialog from '@/updater/ChangelogDialog.vue'
import { UPGRADE_POPUP_DELAY_MS } from '@/updater/upgradeLog'

const loadUnread = vi.fn()
const confirmCurrentVersion = vi.fn()
const needsUnreadPopup = vi.fn(() => true)
const hasHost = vi.fn(() => true)
const logs = ref([
  { version: '1.0.0', contents: 'Added search\nhttps://github.com/foxycape/core/issues/1' },
])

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
    resolveAppPackageHref: async () => '',
  }),
}))

vi.mock('@/updater/useUpgradeLog', () => ({
  useUpgradeLog: () => ({
    logs,
    isLoading: ref(false),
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
    loadUnread.mockResolvedValue(logs.value)
    needsUnreadPopup.mockReturnValue(true)
    hasHost.mockReturnValue(true)
  })

  afterEach(() => {
    vi.useRealTimers()
    loadUnread.mockReset()
    confirmCurrentVersion.mockReset()
    needsUnreadPopup.mockReset()
    hasHost.mockReset()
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
})
