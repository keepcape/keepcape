import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PlansPage from '@/user-center/plans/PlansPage.vue'
import { setHostContext } from '@/hostContext'
import { setCurrentUser } from '@/user'
import type { User } from '@/user/types'
import { useHomeShellStore } from '@/stores'
import { checkoutSku } from '@/user-center/plans/checkout'
import { useCheckoutStore } from '@/user-center/plans/useCheckout'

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
  setHostContext({
    apiClient: { get },
    account: { refreshUser: vi.fn() },
    device: { getOS: () => 'windows', getLanguage: () => 'en-US' },
    settings: { appearance: { language: 'en-US' } },
    ...overrides,
  } as never)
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
    const { wrapper } = mountPlans()
    await flushPromises()
    expect(wrapper.find('[data-id="user-center-plans-page"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-membership"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-plans-empty"]').exists()).toBe(true)
  })

  it('expands a redeem code field under the current plan', async () => {
    const { wrapper } = mountPlans()
    await flushPromises()
    const toggle = wrapper.get('[data-id="user-center-plans-redeem-toggle"]')
    const membership = wrapper.get('[data-id="user-center-membership"]').element
    const subscriptions = wrapper.get('[data-id="user-center-plans-subscriptions"]').element
    expect(membership.compareDocumentPosition(toggle.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(toggle.element.compareDocumentPosition(subscriptions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(wrapper.find('[data-id="user-center-plans-redeem-input"]').exists()).toBe(false)
    await toggle.trigger('click')
    const input = wrapper.get('[data-id="user-center-plans-redeem-input"]')
    expect(input.exists()).toBe(true)
    await wrapper.get('[data-id="user-center-plans-redeem-form"]').trigger('submit')
    expect(wrapper.get('[data-id="user-center-plans-redeem-error"]').text()).toContain('Enter a redeem code')
    await input.setValue('  ')
    await wrapper.get('[data-id="user-center-plans-redeem-form"]').trigger('submit')
    expect(wrapper.get('[data-id="user-center-plans-redeem-error"]').text()).toContain('Enter a redeem code')
    await toggle.trigger('click')
    expect(wrapper.find('[data-id="user-center-plans-redeem-input"]').exists()).toBe(false)
  })

  it('redeems a code and refreshes the current user', async () => {
    const post = vi.fn(async () => ({ success: true }))
    const refreshUser = vi.fn(async () => undefined)
    setPlansHost({
      apiClient: { get, post },
      account: { refreshUser },
    })
    const { wrapper } = mountPlans()
    await flushPromises()
    await wrapper.get('[data-id="user-center-plans-redeem-toggle"]').trigger('click')
    await wrapper.get('[data-id="user-center-plans-redeem-input"]').setValue('GIFT-YEAR')
    await wrapper.get('[data-id="user-center-plans-redeem-form"]').trigger('submit')
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/reader/pay/redeemcoupon', { couponCode: 'GIFT-YEAR' }, true)
    expect(refreshUser).toHaveBeenCalledWith(true)
    expect(wrapper.find('[data-id="user-center-plans-redeem-input"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plans-redeem-error"]').exists()).toBe(false)
  })

  it('shows a used redeem code error', async () => {
    const post = vi.fn(async () => ({ success: false, description: 'coupon_used' }))
    setPlansHost({
      apiClient: { get, post },
      account: { refreshUser: vi.fn() },
    })
    const { wrapper } = mountPlans()
    await flushPromises()
    await wrapper.get('[data-id="user-center-plans-redeem-toggle"]').trigger('click')
    await wrapper.get('[data-id="user-center-plans-redeem-input"]').setValue('USED-CODE')
    await wrapper.get('[data-id="user-center-plans-redeem-form"]').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[data-id="user-center-plans-redeem-error"]').text()).toContain('already been used')
  })

  it('renders membership cards without token packs or period tabs when there are few SKUs', async () => {
    get.mockResolvedValue(catalog)
    setPlansHost()
    const { wrapper } = mountPlans()
    await flushPromises()
    expect(wrapper.get('[data-id="user-center-plans-subscriptions"]').text()).toContain('Membership')
    expect(wrapper.find('[data-id="user-center-plans-period-tabs"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plans-period-year-off"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plan-sku-basic"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-plan-sku-pro"]').exists()).toBe(true)
    expect(wrapper.get('[data-id="user-center-plan-sync-benefit"]').text()).toContain('Multi-device sync')
    await wrapper.get('[data-id="user-center-plan-sync-more"]').trigger('click')
    expect(findOverlay('user-center-plans-sync-detail')).toBeTruthy()
    expect(wrapper.find('[data-id="user-center-plan-sku-token"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plan-sku-storage"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plans-storage"]').exists()).toBe(false)
    const buy = wrapper.get('[data-id="user-center-plan-buy-pro"]')
    expect(buy.attributes('disabled')).toBeDefined()
    expect(buy.text()).toContain('Purchases are not available on this platform yet')
  })

  it('auto-opens token packs when a free user arrives with the tokens anchor', async () => {
    get.mockResolvedValue(catalog)
    setPlansHost()
    setCurrentUser(loggedIn({ isVip: 0 }))
    mountPlans((pinia) => {
      useHomeShellStore(pinia).openPlans('tokens')
    })
    await flushPromises()
    expect(findOverlay('user-center-plans-tokens')).toBeTruthy()
  })

  it('auto-opens token packs when a member arrives with the tokens anchor', async () => {
    get.mockResolvedValue(catalog)
    setPlansHost()
    setCurrentUser(
      loggedIn({
        isVip: 1,
        vipState: { purchasetype: 2, expired: false, serviceKind: 'basic' },
      }),
    )
    mountPlans((pinia) => {
      useHomeShellStore(pinia).openPlans('tokens')
    })
    await flushPromises()
    expect(findOverlay('user-center-plans-tokens')).toBeTruthy()
  })

  it('opens the token pack dialog from the remaining AI quota buy button', async () => {
    get.mockResolvedValue(catalog)
    setPlansHost()
    const { wrapper } = mountPlans()
    await flushPromises()
    await wrapper.get('[data-id="user-center-plan-buy-tokens"]').trigger('click')
    expect(findOverlay('user-center-plans-tokens')).toBeTruthy()
    expect(findOverlay('user-center-plan-sku-token')).toBeTruthy()
    expect(findOverlay('user-center-plan-sku-token')?.querySelector('[data-id="user-center-plan-sync-more"]')).toBeNull()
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
    setHostContext({ payment: { purchase: pay } } as never)
    await expect(checkoutSku('alipay', '1', '2')).resolves.toEqual({ status: 'pending' })
    expect(pay).toHaveBeenCalledWith('alipay', '1', '2')
  })
})
