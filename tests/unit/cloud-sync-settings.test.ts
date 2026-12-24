import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CloudSyncSettings from '@/components/cloud/CloudSyncSettings.vue'
import { setHostContext } from '@/hostContext'
import { useHomeShellStore } from '@/stores/useHomeShellStore'
import { setCurrentUser } from '../testUserSession'
import { createUserSession } from '@/user/userQueries'
import type { User } from '@/user/types'

const signedIn = (overrides: Partial<User> = {}): User =>
  ({
    accessToken: 'tok',
    accessTokenExpirationTime: new Date(Date.now() + 60_000),
    refreshToken: 'ref',
    refreshTokenExpirationTime: new Date(Date.now() + 60_000),
    enableCloudDataSync: true,
    currentFileLength: 100,
    maxFileLength: 100,
    ...overrides,
  }) as User

const host = {
  services: {
    googleDrive: {},
    collectedImage: {},
    saveImage: {},
    userSession: createUserSession(),
  },
  cloudSyncSettings: { bookSyncScope: 'all', storageBackend: 'official' },
  cloudSynchronizer: {
    state: 'idle',
    allowsSyncPlan: (user: { isVip?: number } | undefined) => user?.isVip === 1,
  },
  settings: { appearance: { language: 'en' } },
  storage: {},
  events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
  cloudAccountPrefs: { update: vi.fn() },
}

const mountSettings = () => {
  const pinia = createPinia()
  setActivePinia(pinia)
  return {
    wrapper: mount(CloudSyncSettings, {
      global: { plugins: [pinia] },
    }),
    homeShell: useHomeShellStore(),
  }
}

describe('CloudSyncSettings paid sync', () => {
  afterEach(() => {
    setHostContext(undefined as never)
    setCurrentUser(undefined)
  })

  it('shows the trial line only while signed out', async () => {
    setHostContext(host as never)
    setCurrentUser(undefined)
    const { wrapper } = mountSettings()
    await flushPromises()
    expect(wrapper.get('[data-id="cloud-sync-trial-hint"]').text()).toContain('7 days')
  })

  it('sends a signed-in free user to plans instead of enabling sync', async () => {
    setHostContext(host as never)
    setCurrentUser(signedIn({ isVip: 0, enableCloudDataSync: false }))
    const { wrapper, homeShell } = mountSettings()
    await flushPromises()
    expect(wrapper.find('[data-id="cloud-sync-trial-hint"]').exists()).toBe(false)
    await wrapper.get('[data-id="cloud-sync-enable"] [role="switch"]').trigger('click')
    expect(homeShell.userSection).toBe('plans')
    expect(wrapper.get('[data-id="cloud-sync-enable"] [role="switch"]').attributes('aria-checked')).toBe(
      'false',
    )
  })

  it('refreshes a stale sync time when the page becomes visible', async () => {
    const settings = host.cloudSyncSettings as { lastCloudSynchronizationDate?: Date }
    settings.lastCloudSynchronizationDate = new Date(Date.now() - 20 * 60 * 1000)
    setHostContext(host as never)
    setCurrentUser(
      signedIn({
        isVip: 1,
        vipState: { purchasetype: 2, expired: false, serviceKind: 'basic' },
      }),
    )
    const { wrapper } = mountSettings()
    try {
      await flushPromises()
      expect(wrapper.get('[data-id="cloud-sync-status"]').text()).toContain('10 minutes')

      settings.lastCloudSynchronizationDate = new Date()
      document.dispatchEvent(new Event('visibilitychange'))
      await flushPromises()
      const status = wrapper.get('[data-id="cloud-sync-status"]').text()
      expect(status).toContain('Last synced')
      expect(status).not.toContain('10 minutes')
    } finally {
      settings.lastCloudSynchronizationDate = undefined
      wrapper.unmount()
    }
  })

  it('lets a Basic subscriber keep the usage bar and upgrade when storage is full', async () => {
    setHostContext(host as never)
    setCurrentUser(
      signedIn({
        isVip: 1,
        vipState: { purchasetype: 2, expired: false, serviceKind: 'basic' },
      }),
    )
    const { wrapper, homeShell } = mountSettings()
    await flushPromises()
    expect(wrapper.find('[data-id="cloud-sync-open-plans"]').exists()).toBe(true)
    expect(wrapper.get('[data-id="cloud-sync-open-plans"]').text()).toContain('Get Pro')
    await wrapper.get('[data-id="cloud-sync-open-plans"]').trigger('click')
    expect(homeShell.userSection).toBe('plans')
  })

  it('does not sell storage packs to Pro subscribers', async () => {
    setHostContext(host as never)
    setCurrentUser(
      signedIn({
        isVip: 1,
        planTier: 'pro',
        vipState: { purchasetype: 2, expired: false, serviceKind: 'pro' },
      }),
    )
    const { wrapper } = mountSettings()
    await flushPromises()
    expect(wrapper.get('[data-id="cloud-sync-open-plans"]').text()).toContain('View plans')
  })
})
