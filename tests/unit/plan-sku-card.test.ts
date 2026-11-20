import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { setHostContext } from '@/hostContext'
import PlanSkuCard from '@/user-center/plans/PlanSkuCard.vue'
import type { PlanSku } from '@/user-center/plans/planTypes'

const findOverlay = (id: string) => document.querySelector(`[data-id="${id}"]`)

const sku = (overrides: Partial<PlanSku> = {}): PlanSku => ({
  id: 'sku-1',
  title: 'Basic',
  currentPrice: 8,
  currencySymbol: '¥',
  membershipType: 1,
  ...overrides,
})

const mountCard = (kind: 'basic' | 'pro' | 'token', next = sku()) =>
  mount(PlanSkuCard, {
    attachTo: document.body,
    props: {
      sku: next,
      kind,
      tier: 'none',
      canPay: false,
    },
  })

describe('PlanSkuCard', () => {
  afterEach(() => {
    document.body.replaceChildren()
    setHostContext(undefined as never)
  })

  it('shows a learn-more sync benefit on membership cards and opens the detail dialog', async () => {
    const wrapper = mountCard('basic', sku({ storageSpaceSize: 0, includesAITokenCount: 0 }))
    const row = wrapper.get('[data-id="user-center-plan-sync-benefit"]')
    expect(row.text()).toContain('Multi-device sync')
    expect(row.text()).toContain('Learn more')
    expect(findOverlay('user-center-plans-sync-detail')).toBeNull()
    await wrapper.get('[data-id="user-center-plan-sync-more"]').trigger('click')
    const overlay = findOverlay('user-center-plans-sync-detail')
    expect(overlay).toBeTruthy()
    expect(overlay?.textContent).toContain('highlights, notes, and reading progress')
    expect(overlay?.textContent).toContain('paragraph insights')
    wrapper.unmount()
  })

  it('does not add the sync benefit to token packs', () => {
    const wrapper = mountCard(
      'token',
      sku({ title: '100K pack', includesAITokenCount: 100000, type: 1 }),
    )
    expect(wrapper.find('[data-id="user-center-plan-sync-benefit"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plan-sync-more"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('shows the store price without the database market price', () => {
    const wrapper = mount(PlanSkuCard, {
      attachTo: document.body,
      props: {
        sku: sku({ currentPrice: 18, marketPrice: 28, membershipType: 4 }),
        kind: 'pro',
        tier: 'none',
        canPay: false,
        storePrice: {
          productId: 'pro-year',
          formattedPrice: '$120.00',
          amount: 120,
          currencyCode: 'USD',
        },
      },
    })
    expect(wrapper.text()).toContain('$120.00')
    expect(wrapper.text()).not.toContain('¥18')
    expect(wrapper.find('[data-id="user-center-plan-sku-market-price"]').exists()).toBe(false)
    expect(wrapper.get('[data-id="user-center-plan-sku-monthly-average"]').text()).toContain('$10.00')
    wrapper.unmount()
  })

  it('hides the monthly average when the store price has no numeric amount', () => {
    const wrapper = mount(PlanSkuCard, {
      attachTo: document.body,
      props: {
        sku: sku({ membershipType: 4, currentPrice: 108, marketPrice: 128 }),
        kind: 'pro',
        tier: 'none',
        canPay: false,
        storePrice: { productId: 'pro-year', formattedPrice: 'US$99' },
      },
    })
    expect(wrapper.text()).toContain('US$99')
    expect(wrapper.find('[data-id="user-center-plan-sku-market-price"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plan-sku-monthly-average"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('hides the database price and disables buying until the store price loads', () => {
    setHostContext({
      payment: { isNative: true },
      device: { getOS: () => 'ios', getLanguage: () => 'en-US' },
      settings: { appearance: { language: 'en-US' } },
    } as never)
    const wrapper = mount(PlanSkuCard, {
      attachTo: document.body,
      props: {
        sku: sku({ currentPrice: 18, marketPrice: 28 }),
        kind: 'pro',
        tier: 'none',
        canPay: true,
      },
    })
    expect(wrapper.text()).not.toContain('¥18')
    expect(wrapper.text()).not.toContain('¥28')
    expect(wrapper.text()).toContain('Price unavailable')
    expect(wrapper.get('[data-id="user-center-plan-buy-pro"]').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('shows a strikethrough market price when it is higher than the current price', () => {
    const wrapper = mountCard('basic', sku({ currentPrice: 18, marketPrice: 28 }))
    expect(wrapper.get('[data-id="user-center-plan-sku-market-price"]').text()).toBe('¥28')
    wrapper.unmount()
  })

  it('hides the market price when it is missing or not higher', () => {
    const withoutMarket = mountCard('basic')
    expect(withoutMarket.find('[data-id="user-center-plan-sku-market-price"]').exists()).toBe(false)
    withoutMarket.unmount()

    const samePrice = mountCard('basic', sku({ currentPrice: 8, marketPrice: 8 }))
    expect(samePrice.find('[data-id="user-center-plan-sku-market-price"]').exists()).toBe(false)
    samePrice.unmount()
  })

  it('puts token amount and price side by side on token packs', () => {
    const wrapper = mountCard(
      'token',
      sku({ title: '100K pack', includesAITokenCount: 100000, currentPrice: 6, type: 1 }),
    )
    expect(wrapper.get('[data-id="user-center-plan-sku-token-amount"]').text()).toBe('100K')
    expect(wrapper.get('[data-id="user-center-plan-sku-token-price"]').text()).toBe('¥6')
    expect(wrapper.text()).toContain('Tokens')
    expect(wrapper.text()).not.toContain('AI quota: 100K')
    wrapper.unmount()
  })

  it('shows the membership badge and skips the generic recommended label', () => {
    const ownBadge = mount(PlanSkuCard, {
      attachTo: document.body,
      props: {
        sku: sku({ title: 'Pro', badge: 'Pro' }),
        kind: 'pro',
        tier: 'none',
        canPay: false,
        recommended: true,
      },
    })
    expect(ownBadge.get('[data-id="user-center-plan-sku-badge"]').text()).toBe('Pro')
    expect(ownBadge.text()).not.toContain('Recommended')
    ownBadge.unmount()

    const generic = mount(PlanSkuCard, {
      attachTo: document.body,
      props: {
        sku: sku({ title: 'Pro' }),
        kind: 'pro',
        tier: 'none',
        canPay: false,
        recommended: true,
      },
    })
    expect(generic.find('[data-id="user-center-plan-sku-badge"]').exists()).toBe(false)
    expect(generic.text()).not.toContain('Recommended')
    generic.unmount()
  })

  it('lets a Basic member buy Pro with Subscribe or Buy, not Upgrade', () => {
    const subscribe = mount(PlanSkuCard, {
      attachTo: document.body,
      props: {
        sku: sku({ title: 'Pro month', type: 2 }),
        kind: 'pro',
        tier: 'basic',
        canPay: true,
      },
    })
    expect(subscribe.get('[data-id="user-center-plan-buy-pro"]').text()).toContain('Subscribe')
    expect(subscribe.text()).not.toContain('Upgrade')
    subscribe.unmount()

    const purchase = mount(PlanSkuCard, {
      attachTo: document.body,
      props: {
        sku: sku({ title: 'Pro year', type: 1, membershipType: 4 }),
        kind: 'pro',
        tier: 'basic',
        canPay: true,
      },
    })
    expect(purchase.get('[data-id="user-center-plan-buy-pro"]').text()).toContain('Buy')
    expect(purchase.text()).not.toContain('Upgrade')
    purchase.unmount()
  })
})
