import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { setHostContext } from '@/hostContext'
import { attachCheckoutHost } from './checkoutTestHost'
import PlanSkuCard from '@/components/user-center/plans/PlanSkuCard.vue'
import type { PlanSku } from '@/user-center/plans/planTypes'
import { estimateTokenQuota, formatQuotaCount } from '@/user-center/plans/tokenQuotaEstimate'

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

  it('shows a sync help icon on membership cards and opens the detail dialog', async () => {
    const wrapper = mountCard('basic', sku({ storageSpaceSize: 0, includesAITokenCount: 0 }))
    const row = wrapper.get('[data-id="user-center-plan-sync-benefit"]')
    expect(row.text()).toContain('Multi-device sync')
    expect(row.text()).not.toContain('Learn more')
    expect(wrapper.get('[data-id="user-center-plan-sync-more"]').attributes('aria-label')).toBe('Learn more')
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
    attachCheckoutHost({
      payment: { isNative: true },
      device: { getOS: () => 'ios', getLanguage: () => 'en-US', getHostType: () => 'native' },
      settings: { appearance: { language: 'en-US' } },
    })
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
    expect(wrapper.get('[data-id="user-center-plan-token-more"]').text()).toBe('Learn more')
    expect(wrapper.text()).not.toContain('AI quota: 100K')
    wrapper.unmount()
  })

  it('estimates each AI use from the token amount on its own', () => {
    expect(estimateTokenQuota(10_000_000)).toEqual({
      explain: 4000,
      lookup: 5000,
      selection: 2500,
      qa: 500,
      characters: 1_000_000,
    })
    expect(formatQuotaCount(1_000_000, 'zh-cn')).toBe('100万')
    expect(formatQuotaCount(1_000_000, 'zh-tw')).toBe('100萬')
    expect(formatQuotaCount(6666, 'zh-cn')).toBe('6666')
    expect(formatQuotaCount(6666, 'en-us')).toBe('6,666')
  })

  it('opens the shared quota detail from a membership plan and a token pack', async () => {
    const membership = mountCard('basic', sku({ includesAITokenCount: 10_000_000 }))
    const benefit = membership.get('[data-id="user-center-plan-token-benefit"]')
    expect(benefit.text()).toContain('AI quota: 10M')
    expect(benefit.text()).toContain('(Learn more)')
    await membership.get('[data-id="user-center-plan-token-more"]').trigger('click')
    const membershipOverlay = findOverlay('user-center-plans-token-quota')
    expect(membershipOverlay?.textContent).toContain('10M is about enough for any one of these:')
    expect(membershipOverlay?.textContent).toContain('about 4,000 AI explanations')
    expect(membershipOverlay?.textContent).toContain('or about 5,000 AI word lookups')
    expect(membershipOverlay?.textContent).toContain('or about 2,500 AI selection translations')
    expect(membershipOverlay?.textContent).toContain('or about 500 AI questions')
    expect(membershipOverlay?.textContent).toContain('or about 1,000,000 characters of full-text translation')
    membership.unmount()

    const pack = mountCard(
      'token',
      sku({ title: '10M pack', includesAITokenCount: 10_000_000, currentPrice: 30, type: 1 }),
    )
    expect(pack.find('[data-id="user-center-plan-token-benefit"]').exists()).toBe(false)
    await pack.get('[data-id="user-center-plan-token-more"]').trigger('click')
    const packOverlay = findOverlay('user-center-plans-token-quota')
    expect(packOverlay?.textContent).toContain('about 4,000 AI explanations')
    expect(packOverlay?.textContent).toContain('or about 1,000,000 characters of full-text translation')
    pack.unmount()
  })

  it('tells members with no AI quota to configure their own model', async () => {
    const wrapper = mountCard('basic', sku({ includesAITokenCount: 0 }))
    const benefit = wrapper.get('[data-id="user-center-plan-token-benefit"]')
    expect(benefit.text()).toContain('AI quota: 0')
    expect(benefit.text()).toContain('(Learn more)')
    await wrapper.get('[data-id="user-center-plan-token-more"]').trigger('click')
    const overlay = findOverlay('user-center-plans-token-quota')
    expect(overlay?.textContent).toContain('You need to configure your own AI model.')
    expect(overlay?.textContent).not.toContain('AI explanations')
    expect(overlay?.querySelector('[data-id="user-center-plans-token-quota-foot"]')).toBeNull()
    wrapper.unmount()

    const pack = mountCard('token', sku({ title: 'Empty pack', includesAITokenCount: 0, type: 1 }))
    expect(pack.find('[data-id="user-center-plan-token-more"]').exists()).toBe(false)
    expect(pack.text()).not.toContain('Tokens')
    pack.unmount()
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
