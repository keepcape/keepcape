import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PlansPage from '@/components/user-center/plans/PlansPage.vue'
import { setHostContext } from '@/hostContext'
import { setCurrentUser } from '../testUserSession'
import type { User } from '@/user/types'
import { useHomeShellStore } from '@/stores'
import { useCheckoutStore } from '@/stores/useCheckoutStore'
import { attachCheckoutHost } from './checkoutTestHost'

const get = vi.fn()
const purchase = vi.fn(async () => ({ status: 'pending' }))

const findOverlay = (id: string) => document.querySelector(`[data-id="${id}"]`)

const loggedIn = (overrides: Partial<User> = {}): User =>
  ({
    accessToken: 'tok',
    accessTokenExpirationTime: new Date(Date.now() + 60_000),
    refreshToken: 'ref',
    refreshTokenExpirationTime: new Date(Date.now() + 60_000),
    ...overrides,
  }) as User

const setPlansHost = (overrides: Record<string, unknown> = {}) => {
  const host = {
    apiClient: { get },
    account: { refreshUser: vi.fn() },
    device: { getOS: () => 'windows', getLanguage: () => 'en-US' },
    settings: { appearance: { language: 'en-US' } },
    ...overrides,
  }
  attachCheckoutHost(host)
}

const mountPlans = (setup?: (pinia: ReturnType<typeof createPinia>) => void) => {
  const pinia = createPinia()
  setup?.(pinia)
  return {
    pinia,
    wrapper: mount(PlansPage, {
      attachTo: document.body,
      global: {
        plugins: [pinia],
      },
    }),
  }
}

const catalog = {
  success: true,
  data: {
    itemList: [
      {
        id: 3,
        serviceKind: 'basic',
        skus: [
          {
            id: 'basic-month',
            title: 'Basic',
            currentPrice: 8,
            currencySymbol: '¥',
            membershipType: 1,
            serviceKind: 'basic',
            isOnShelf: 1,
          },
        ],
      },
      {
        id: 4,
        serviceKind: 'pro',
        skus: [
          {
            id: 'pro-month',
            title: 'Pro',
            currentPrice: 18,
            currencySymbol: '¥',
            membershipType: 1,
            includesAITokenCount: 60000,
            serviceKind: 'pro',
            isOnShelf: 1,
          },
        ],
      },
      {
        id: 5,
        goodsType: 4,
        skus: [
          {
            id: 'pack-10',
            title: '100K pack',
            currentPrice: 6,
            currencySymbol: '¥',
            type: 1,
            includesAITokenCount: 100000,
            isOnShelf: 1,
          },
        ],
      },
      {
        id: 7,
        goodsType: 7,
        skus: [
          {
            id: 'store-5',
            title: '+5GB',
            currentPrice: 12,
            currencySymbol: '¥',
            type: 1,
            storageSpaceSize: 5 * 1024 * 1024 * 1024,
            isOnShelf: 1,
          },
        ],
      },
    ],
  },
}

describe('PlansPage', () => {
  afterEach(() => {
    document.body.replaceChildren()
    setHostContext(undefined as never)
    setCurrentUser(undefined)
    get.mockReset()
    purchase.mockClear()
  })

  it('shows an empty catalog without a host', async () => {
    setHostContext(undefined as never)
    const { wrapper } = mountPlans()
    await flushPromises()
    expect(wrapper.find('[data-id="user-center-plans-page"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-membership"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plans-redeem-toggle"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plans-empty"]').exists()).toBe(true)
  })

  it('renders membership cards without token packs or period tabs when there are few SKUs', async () => {
    get.mockResolvedValue(catalog)
    setPlansHost()
    const { wrapper } = mountPlans()
    await flushPromises()
    expect(wrapper.get('[data-id="user-center-plans-subscriptions"]').text()).toContain('Membership')
    expect(wrapper.find('[data-id="user-center-plans-period-tabs"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plans-period-year-off"]').exists()).toBe(false)
    const membershipPanel = wrapper.get('[data-id="user-center-plans-membership-panel"]')
    const tokensPanel = wrapper.get('[data-id="user-center-plans-tokens-panel"]')
    expect(membershipPanel.attributes('inert')).toBeUndefined()
    expect(tokensPanel.attributes('inert')).toBeDefined()
    expect(membershipPanel.find('[data-id="user-center-plan-sku-basic"]').exists()).toBe(true)
    expect(membershipPanel.find('[data-id="user-center-plan-sku-pro"]').exists()).toBe(true)
    expect(membershipPanel.find('[data-id="user-center-plan-sku-token"]').exists()).toBe(false)
    expect(wrapper.get('[data-id="user-center-plan-sync-benefit"]').text()).toContain('Multi-device sync')
    await wrapper.get('[data-id="user-center-plan-sync-more"]').trigger('click')
    expect(findOverlay('user-center-plans-sync-detail')).toBeTruthy()
    expect(tokensPanel.find('[data-id="user-center-plan-sku-token"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-plan-sku-storage"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plans-storage"]').exists()).toBe(false)
    const buy = wrapper.get('[data-id="user-center-plan-buy-pro"]')
    expect(buy.attributes('disabled')).toBeDefined()
    expect(buy.text()).toContain('Purchases are not available on this platform yet')
  })

  it('shows the token pack list when a free user arrives with the tokens anchor', async () => {
    get.mockResolvedValue(catalog)
    setPlansHost()
    setCurrentUser(loggedIn({ isVip: 0 }))
    const { wrapper } = mountPlans((pinia) => {
      useHomeShellStore(pinia).openPlans('tokens')
    })
    await flushPromises()
    const membershipPanel = wrapper.get('[data-id="user-center-plans-membership-panel"]')
    const tokensPanel = wrapper.get('[data-id="user-center-plans-tokens-panel"]')
    expect(tokensPanel.attributes('inert')).toBeUndefined()
    expect(membershipPanel.attributes('inert')).toBeDefined()
    expect(tokensPanel.find('[data-id="user-center-plan-sku-token"]').exists()).toBe(true)
    expect(membershipPanel.find('[data-id="user-center-plan-sku-basic"]').exists()).toBe(true)
    expect(findOverlay('user-center-plans-tokens')).toBeNull()
  })

  it('shows the token pack list when a member arrives with the tokens anchor', async () => {
    get.mockResolvedValue(catalog)
    setPlansHost()
    setCurrentUser(
      loggedIn({
        isVip: 1,
        vipState: { purchasetype: 2, expired: false, serviceKind: 'basic' },
      }),
    )
    const { wrapper } = mountPlans((pinia) => {
      useHomeShellStore(pinia).openPlans('tokens')
    })
    await flushPromises()
    const membershipPanel = wrapper.get('[data-id="user-center-plans-membership-panel"]')
    const tokensPanel = wrapper.get('[data-id="user-center-plans-tokens-panel"]')
    expect(tokensPanel.attributes('inert')).toBeUndefined()
    expect(membershipPanel.attributes('inert')).toBeDefined()
    expect(tokensPanel.find('[data-id="user-center-plan-sku-token"]').exists()).toBe(true)
    expect(findOverlay('user-center-plans-tokens')).toBeNull()
  })

  it('groups membership SKUs into period tabs when more than three are available', async () => {
    get.mockResolvedValue({
      success: true,
      data: {
        itemList: [
          {
            id: 3,
            serviceKind: 'basic',
            skus: [
              {
                id: 'basic-month',
                title: 'Basic month',
                currentPrice: 8,
                currencySymbol: '¥',
                membershipType: 1,
                type: 2,
                serviceKind: 'basic',
                isOnShelf: 1,
              },
              {
                id: 'basic-quarter',
                title: 'Basic quarter',
                currentPrice: 20,
                currencySymbol: '¥',
                membershipType: 2,
                type: 2,
                serviceKind: 'basic',
                isOnShelf: 1,
              },
              {
                id: 'basic-year',
                title: 'Basic year',
                currentPrice: 80,
                currencySymbol: '¥',
                membershipType: 4,
                type: 1,
                serviceKind: 'basic',
                isOnShelf: 1,
              },
            ],
          },
          {
            id: 4,
            serviceKind: 'pro',
            skus: [
              {
                id: 'pro-month',
                title: 'Pro month',
                currentPrice: 18,
                currencySymbol: '¥',
                membershipType: 1,
                type: 2,
                includesAITokenCount: 60000,
                serviceKind: 'pro',
                isOnShelf: 1,
              },
            ],
          },
        ],
      },
    })
    setPlansHost({ payment: { purchase } })
    const { wrapper } = mountPlans()
    await flushPromises()
    expect(wrapper.find('[data-id="user-center-plans-period-tabs"]').exists()).toBe(true)
    expect(wrapper.get('[data-id="user-center-plans-period-year-off"]').text()).toContain('20% off')
    expect(wrapper.text()).toContain('Basic month')
    expect(wrapper.text()).toContain('Pro month')
    expect(wrapper.text()).not.toContain('Basic year')
    expect(wrapper.get('[data-id="user-center-plan-buy-basic"]').text()).toContain('Subscribe')
    await wrapper.get('[data-id="user-center-plans-period-year"]').trigger('click')
    expect(wrapper.text()).toContain('Basic year')
    expect(wrapper.text()).not.toContain('Basic month')
    expect(wrapper.get('[data-id="user-center-plan-buy-basic"]').text()).toContain('Buy')
  })

  it('opens the checkout page when the host can pay', async () => {
    get.mockResolvedValue(catalog)
    setPlansHost({ payment: { purchase } })
    setCurrentUser(loggedIn())
    const { wrapper, pinia } = mountPlans()
    await flushPromises()
    await wrapper.get('[data-id="user-center-plan-buy-pro"]').trigger('click')
    expect(useHomeShellStore(pinia).userSection).toBe('checkout')
    expect(useCheckoutStore(pinia).pendingSku?.id).toBe('pro-month')
    expect(findOverlay('user-center-checkout')).toBeNull()
  })

  it('asks the user to sign in and keeps the pending sku', async () => {
    get.mockResolvedValue(catalog)
    setPlansHost({ payment: { purchase } })
    const { wrapper, pinia } = mountPlans()
    await flushPromises()
    await wrapper.get('[data-id="user-center-plan-buy-pro"]').trigger('click')
    expect(useHomeShellStore(pinia).isLoginOpen).toBe(true)
    expect(useCheckoutStore(pinia).pendingSku?.id).toBe('pro-month')
    expect(useHomeShellStore(pinia).userSection).toBeNull()
  })
})

describe('checkoutSku', () => {
  afterEach(() => {
    setHostContext(undefined as never)
  })

  it('calls host.payment.purchase', async () => {
    const pay = vi.fn(async () => ({ status: 'pending' }))
    const checkout = attachCheckoutHost({ payment: { purchase: pay } })
    await expect(checkout.checkoutSku('alipay', '1', '2')).resolves.toEqual({ status: 'pending' })
    expect(pay).toHaveBeenCalledWith('alipay', '1', '2')
  })
})
