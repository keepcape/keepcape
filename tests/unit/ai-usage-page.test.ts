import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AiUsagePage from '@/components/user-center/AiUsagePage.vue'
import { setHostContext } from '@/hostContext'
import { setCurrentUser } from '../testUserSession'
import type { User } from '@/user/types'
import { useHomeShellStore, useWorkspaceStore } from '@/stores'

const loggedIn = (overrides: Partial<User> = {}): User =>
  ({
    accessToken: 'tok',
    accessTokenExpirationTime: new Date(Date.now() + 60_000),
    refreshToken: 'ref',
    refreshTokenExpirationTime: new Date(Date.now() + 60_000),
    ...overrides,
  }) as User

const get = vi.fn()
const saveUser = vi.fn(async (user: { availableAITokenCount?: number }) => {
  setCurrentUser(
    loggedIn({
      availableAITokenCount: user.availableAITokenCount,
    }),
  )
})

const mountUsage = () => {
  const pinia = createPinia()
  return {
    pinia,
    wrapper: mount(AiUsagePage, {
      global: {
        plugins: [pinia],
      },
    }),
  }
}

const setUsageHost = () => {
  setHostContext({
    apiClient: { get },
    account: {
      getUser: async () => ({ availableAITokenCount: 100, accessToken: 'tok' }),
      saveUser,
    },
    settings: { appearance: { language: 'en-US' } },
  } as never)
}

describe('AiUsagePage', () => {
  afterEach(() => {
    setHostContext(undefined as never)
    setCurrentUser(undefined)
    get.mockReset()
    saveUser.mockClear()
  })

  it('shows remaining quota and an empty trend without a host', async () => {
    setHostContext({
      settings: { appearance: { language: 'en-US' } },
    } as never)
    setCurrentUser(loggedIn({ availableAITokenCount: 12800 }))
    const { wrapper, pinia } = mountUsage()
    await flushPromises()
    expect(wrapper.find('[data-id="user-center-ai-usage-page"]').exists()).toBe(true)
    expect(wrapper.get('[data-id="user-center-ai-quota-amount"]').text()).toBe('12.8K')
    expect(wrapper.find('[data-id="user-center-ai-quota-status"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Plenty remaining')
    expect(wrapper.find('[data-id="user-center-ai-usage-buy-tokens"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-ai-usage-empty"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-ai-usage-configure-key"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-ai-usage-join-plan"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Only official model usage is counted')
    await wrapper.get('[data-id="user-center-ai-usage-buy-tokens"]').trigger('click')
    expect(useHomeShellStore(pinia).userSection).toBe('plans')
    expect(useHomeShellStore(pinia).consumePlansAnchor()).toBe('tokens')
  })

  it('renders last-7-day bars from TokenStatistics', async () => {
    const today = new Date()
    const year = today.getFullYear()
    const month = String(today.getMonth() + 1).padStart(2, '0')
    const day = String(today.getDate()).padStart(2, '0')
    const duration = `${year}${month}${day}`
    get.mockImplementation(async (url: string) => {
      if (url === '/reader/ai/tokeninfo') {
        return { success: true, data: { availableAITokenCount: 2400 } }
      }
      return {
        success: true,
        data: [{ duration, inputTokenCount: 10, outputTokenCount: 4, cacheTokenCount: 1 }],
      }
    })
    setUsageHost()
    const { wrapper } = mountUsage()
    await flushPromises()
    expect(get).toHaveBeenCalledWith(
      '/reader/ai/TokenStatistics',
      { type: 'day', mode: 'aggregation', days: 7 },
      true,
    )
    expect(get).toHaveBeenCalledWith('/reader/ai/tokeninfo', {}, true)
    expect(wrapper.get('[data-id="user-center-ai-quota-amount"]').text()).toBe('2.4K')
    expect(wrapper.get('[data-id="user-center-ai-quota-status"]').text()).toContain('Running low')
    expect(wrapper.find('[data-id="user-center-ai-usage-chart"]').exists()).toBe(true)
    expect(wrapper.find(`[data-id="user-center-ai-usage-day-${duration}"]`).exists()).toBe(true)
    expect(wrapper.get('[data-id="user-center-ai-usage-day-detail"]').text()).toContain('15')
    expect(wrapper.find('[data-id="user-center-ai-usage-join-plan"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-ai-usage-buy-tokens"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-ai-usage-upgrade-plan"]').exists()).toBe(false)
  })

  it('shows an error when statistics fail', async () => {
    get.mockResolvedValue({ success: false, description: 'denied' })
    setUsageHost()
    const { wrapper } = mountUsage()
    await flushPromises()
    expect(wrapper.find('[data-id="user-center-ai-usage-error"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Could not load AI usage.')
  })

  it('offers a plan and a token pack when a free user is out of quota', async () => {
    setCurrentUser(loggedIn({ isVip: 0, availableAITokenCount: 0 }))
    const { wrapper, pinia } = mountUsage()
    await flushPromises()
    expect(wrapper.get('[data-id="user-center-ai-quota-status"]').text()).toContain('Official quota used up')
    expect(wrapper.find('[data-id="user-center-ai-usage-join-plan"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-ai-usage-buy-tokens"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-ai-usage-upgrade-plan"]').exists()).toBe(false)
    await wrapper.get('[data-id="user-center-ai-usage-join-plan"]').trigger('click')
    const homeShell = useHomeShellStore(pinia)
    expect(homeShell.userSection).toBe('plans')
    expect(homeShell.consumePlansAnchor()).toBeNull()
    await wrapper.get('[data-id="user-center-ai-usage-buy-tokens"]').trigger('click')
    expect(homeShell.userSection).toBe('plans')
    expect(homeShell.consumePlansAnchor()).toBe('tokens')
    await wrapper.get('[data-id="user-center-ai-usage-configure-key"]').trigger('click')
    expect(useWorkspaceStore(pinia).showAiModelSettings).toBe(true)
  })

  it('offers an upgrade and a token pack when a Basic member is out of quota', async () => {
    setCurrentUser(
      loggedIn({
        isVip: 1,
        availableAITokenCount: 0,
        vipState: { purchasetype: 2, expired: false, serviceKind: 'basic' },
      }),
    )
    const { wrapper, pinia } = mountUsage()
    await flushPromises()
    expect(wrapper.find('[data-id="user-center-ai-usage-upgrade-plan"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-ai-usage-buy-tokens"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-ai-usage-join-plan"]').exists()).toBe(false)
    const homeShell = useHomeShellStore(pinia)
    await wrapper.get('[data-id="user-center-ai-usage-upgrade-plan"]').trigger('click')
    expect(homeShell.userSection).toBe('plans')
    expect(homeShell.consumePlansAnchor()).toBeNull()
    await wrapper.get('[data-id="user-center-ai-usage-buy-tokens"]').trigger('click')
    expect(homeShell.userSection).toBe('plans')
    expect(homeShell.consumePlansAnchor()).toBe('tokens')
  })

  it('offers only a token pack when a Pro member is out of quota', async () => {
    setCurrentUser(
      loggedIn({
        isVip: 1,
        availableAITokenCount: 0,
        planTier: 'pro',
        vipState: { purchasetype: 2, expired: false, serviceKind: 'pro' },
      }),
    )
    const { wrapper, pinia } = mountUsage()
    await flushPromises()
    expect(wrapper.find('[data-id="user-center-ai-usage-buy-tokens"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-ai-usage-join-plan"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-ai-usage-upgrade-plan"]').exists()).toBe(false)
    await wrapper.get('[data-id="user-center-ai-usage-buy-tokens"]').trigger('click')
    const homeShell = useHomeShellStore(pinia)
    expect(homeShell.userSection).toBe('plans')
    expect(homeShell.consumePlansAnchor()).toBe('tokens')
  })
})
