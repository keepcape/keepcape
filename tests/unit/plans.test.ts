import { afterEach, describe, expect, it, vi } from 'vitest'
import type { User } from '@/user/types'
import { applyNamed } from '@foxycape/core/kernal/i18n/applyNamed'
import {
  attachSkuGoods,
  flattenPlanSkus,
  formatSkuExtraDescription,
  formatSkuMarketPrice,
  formatSkuMonthlyAveragePrice,
  formatSkuPrice,
  groupMembershipSkusByPeriod,
  groupPlanSkus,
  isOfficialStorageFull,
  listAvailableBillingPeriods,
  listMembershipSkus,
  pickSubscriptionSku,
  resolveServiceKind,
  resolveSkuAction,
  resolveSkuBillingPeriod,
  resolveSkuBuyKind,
  resolveStorageFullAction,
  resolveSkuPeriodMonths,
  resolveSkuTokenAmount,
  resolveUserPlanTier,
  resolveVisibleServiceKind,
  shouldShowSkuMarketPrice,
  shouldShowSkuMonthlyAverage,
  shouldUsePeriodTabs,
  skuBenefitLines,
  skuDisplayBenefitLines,
  type PlanSku,
} from '@/user-center/plans/planTypes'
import { resolvePlanRequestLanguage, searchVipPlans } from '@/user-center/plans/fetchPlans'
import { canCheckout, isCheckoutFailed, listCheckoutPlatforms } from '@/user-center/plans/checkout'
import { readPlanStatus } from '@/user-center/plans/planStatus'
import { setHostContext } from '@/hostContext'

const sku = (overrides: Partial<PlanSku> = {}): PlanSku => ({
  id: 'sku-1',
  title: 'Sync',
  ...overrides,
})

describe('plan service kinds', () => {
  it('prefers explicit serviceKind from the server and maps legacy names', () => {
    expect(resolveServiceKind(sku({ serviceKind: 'token', goodsType: 3 }))).toBe('token')
    expect(resolveServiceKind(sku({ serviceKind: 'PLUS' }))).toBe('pro')
    expect(resolveServiceKind(sku({ serviceKind: 'sync' }))).toBe('basic')
    expect(
      resolveServiceKind(sku({ serviceKind: 'basic', goodsType: 3, includesAITokenCount: 60000 })),
    ).toBe('basic')
    expect(resolveServiceKind(sku({ serviceKind: 'pro', goodsType: 3, includesAITokenCount: 0 }))).toBe(
      'pro',
    )
  })

  it('infers token packs from recharge goods or one-time AI tokens', () => {
    expect(resolveServiceKind(sku({ goodsType: 4 }))).toBe('token')
    expect(resolveServiceKind(sku({ goodsType: 6 }))).toBe('token')
    expect(resolveServiceKind(sku({ type: 1, includesAITokenCount: 10000 }))).toBe('token')
    expect(
      resolveServiceKind(sku({ goodsType: 3, type: 1, includesAITokenCount: 60000, membershipType: 1 })),
    ).toBe('pro')
  })

  it('infers Pro from subscription tokens or legacy Pro membership types', () => {
    expect(resolveServiceKind(sku({ type: 2, includesAITokenCount: 60000 }))).toBe('pro')
    expect(resolveServiceKind(sku({ membershipType: 10 }))).toBe('pro')
  })

  it('defaults remaining subscription SKUs to Basic', () => {
    expect(resolveServiceKind(sku({ type: 2, membershipType: 1 }))).toBe('basic')
  })
})

describe('user plan tier', () => {
  it('returns none when the user is not an active subscriber', () => {
    expect(resolveUserPlanTier()).toBe('none')
    expect(resolveUserPlanTier({ isVip: 1, vipState: { purchasetype: 1, expired: true } } as User)).toBe(
      'none',
    )
  })

  it('reads explicit planTier or vipState.serviceKind and maps legacy names', () => {
    expect(
      resolveUserPlanTier({
        isVip: 1,
        planTier: 'pro',
        vipState: { purchasetype: 2, expired: false, serviceKind: 'basic' },
      } as User),
    ).toBe('pro')
    expect(
      resolveUserPlanTier({
        isVip: 1,
        vipState: { purchasetype: 2, expired: false, serviceKind: 'sync' },
      } as User),
    ).toBe('basic')
  })

  it('shows only Basic or Pro service kinds', () => {
    expect(
      resolveVisibleServiceKind({
        planTier: 'pro',
        vipState: { purchasetype: 2, serviceKind: 'basic' },
      } as User),
    ).toBe('pro')
    expect(
      resolveVisibleServiceKind({
        vipState: { purchasetype: 2, serviceKind: 'sync' },
      } as User),
    ).toBe('basic')
    expect(
      resolveVisibleServiceKind({
        vipState: { purchasetype: 2, serviceKind: 'plus' },
      } as User),
    ).toBe('pro')
    expect(
      resolveVisibleServiceKind({
        planTier: 'none',
        vipState: { purchasetype: 2, serviceKind: 'pro' },
      } as User),
    ).toBeUndefined()
    expect(
      resolveVisibleServiceKind({
        vipState: { purchasetype: 1, title: '阅读增强' },
      } as User),
    ).toBeUndefined()
  })

  it('falls back to vipState.title keywords', () => {
    expect(
      resolveUserPlanTier({
        isVip: 1,
        vipState: { purchasetype: 1, expired: false, title: '阅读增强' },
      } as User),
    ).toBe('pro')
    expect(
      resolveUserPlanTier({
        isVip: 1,
        vipState: { purchasetype: 1, expired: false, title: '数据同步' },
      } as User),
    ).toBe('basic')
  })
})

describe('sku grouping and actions', () => {
  it('flattens goods, keeps on-shelf SKUs, and groups by kind', () => {
    const skus = flattenPlanSkus([
      {
        id: 11,
        serviceKind: 'basic',
        skus: [sku({ id: 'basic-1' }), sku({ id: 'hidden', isOnShelf: 0 })],
      },
      {
        id: 12,
        goodsType: 4,
        skus: [sku({ id: 'pack-1', includesAITokenCount: 10000, type: 1 })],
      },
      {
        id: 13,
        goodsType: 7,
        skus: [sku({ id: 'store-1', storageSpaceSize: 5 * 1024 * 1024 * 1024, type: 1 })],
      },
    ])
    expect(skus.map((item) => item.id)).toEqual(['basic-1', 'pack-1', 'store-1'])
    expect(skus[0]?.goodsId).toBe('11')
    const grouped = groupPlanSkus(skus)
    expect(grouped.basic).toHaveLength(1)
    expect(grouped.tokens).toHaveLength(1)
    expect(grouped.pro).toHaveLength(0)
    expect(pickSubscriptionSku([sku({ membershipType: 4 }), sku({ id: 'month', membershipType: 1 })])?.id).toBe(
      'month',
    )
  })

  it('maps membership periods and only tabs when more than three membership SKUs exist', () => {
    expect(resolveSkuBillingPeriod(sku({ membershipType: 1 }))).toBe('month')
    expect(resolveSkuBillingPeriod(sku({ membershipType: 2 }))).toBe('quarter')
    expect(resolveSkuBillingPeriod(sku({ membershipType: 3 }))).toBe('quarter')
    expect(resolveSkuBillingPeriod(sku({ membershipType: 4 }))).toBe('year')
    expect(resolveSkuBillingPeriod(sku({ membershipType: 100 }))).toBe('year')
    const membership = [
      sku({ id: 'm1', membershipType: 1, serviceKind: 'basic' }),
      sku({ id: 'q1', membershipType: 2, serviceKind: 'basic' }),
      sku({ id: 'y1', membershipType: 4, serviceKind: 'pro', includesAITokenCount: 1000 }),
      sku({ id: 'life', membershipType: 100, serviceKind: 'pro', includesAITokenCount: 2000 }),
    ]
    expect(listMembershipSkus(membership)).toHaveLength(4)
    expect(shouldUsePeriodTabs(membership)).toBe(true)
    expect(shouldUsePeriodTabs(membership.slice(0, 3))).toBe(false)
    const grouped = groupMembershipSkusByPeriod(membership)
    expect(grouped.month.map((item) => item.id)).toEqual(['m1'])
    expect(grouped.quarter.map((item) => item.id)).toEqual(['q1'])
    expect(grouped.year.map((item) => item.id)).toEqual(['y1', 'life'])
    expect(listAvailableBillingPeriods(membership)).toEqual(['month', 'quarter', 'year'])
  })

  it('sorts each sku group by order descending and keeps equal orders stable', () => {
    const membership = [
      sku({ id: 'basic-low', membershipType: 1, serviceKind: 'basic', order: 0 }),
      sku({ id: 'basic-high', membershipType: 1, serviceKind: 'basic', order: 8 }),
      sku({ id: 'basic-tie', membershipType: 2, serviceKind: 'basic' }),
      sku({ id: 'pro-mid', membershipType: 1, serviceKind: 'pro', order: 3 }),
      sku({ id: 'pro-year', membershipType: 4, serviceKind: 'pro', order: 9 }),
      sku({ id: 'token-low', goodsType: 6, type: 1, includesAITokenCount: 1000, order: 1 }),
      sku({ id: 'token-high', goodsType: 6, type: 1, includesAITokenCount: 2000, order: 6 }),
    ]
    const grouped = groupPlanSkus(membership)
    expect(grouped.basic.map((item) => item.id)).toEqual(['basic-high', 'basic-low', 'basic-tie'])
    expect(grouped.pro.map((item) => item.id)).toEqual(['pro-year', 'pro-mid'])
    expect(grouped.tokens.map((item) => item.id)).toEqual(['token-high', 'token-low'])
    expect(listMembershipSkus(membership).map((item) => item.id)).toEqual([
      'pro-year',
      'basic-high',
      'pro-mid',
      'basic-low',
      'basic-tie',
    ])
    const periods = groupMembershipSkusByPeriod(membership)
    expect(periods.month.map((item) => item.id)).toEqual(['basic-high', 'pro-mid', 'basic-low'])
    expect(periods.quarter.map((item) => item.id)).toEqual(['basic-tie'])
    expect(periods.year.map((item) => item.id)).toEqual(['pro-year'])
  })

  it('uses concrete storage and AI quota benefit lines and omits zero values', () => {
    const translate = (key: string, fallback: string, named?: Record<string, string>) =>
      applyNamed(fallback, named)
    expect(
      skuDisplayBenefitLines(
        sku({
          storageSpaceSize: 5 * 1024 * 1024 * 1024,
          includesAITokenCount: 2_000_000,
          extraDescription: '多端同步',
        }),
        translate,
      ),
    ).toEqual(['Cloud storage: 5.00 GB', 'AI quota: 2M', '多端同步'])
    expect(skuDisplayBenefitLines(sku({ storageSpaceSize: 0, includesAITokenCount: 0 }), translate)).toEqual([])
    expect(resolveSkuTokenAmount(sku({ includesAITokenCount: 100000 }))).toBe('100K')
    expect(
      skuDisplayBenefitLines(sku({ includesAITokenCount: 100000, extraDescription: '随时加购' }), translate, {
        omitTokens: true,
      }),
    ).toEqual(['随时加购'])
    expect(resolveSkuBuyKind(sku({ type: 2 }))).toBe('subscribe')
    expect(resolveSkuBuyKind(sku({ type: 1 }))).toBe('purchase')
    expect(resolveSkuBuyKind(sku({}))).toBe('purchase')
  })

  it('maps subscribe, upgrade, current, included, and purchase actions', () => {
    expect(resolveSkuAction('basic', 'none')).toBe('subscribe')
    expect(resolveSkuAction('basic', 'basic')).toBe('current')
    expect(resolveSkuAction('basic', 'pro')).toBe('included')
    expect(resolveSkuAction('pro', 'basic')).toBe('upgrade')
    expect(resolveSkuAction('pro', 'pro')).toBe('current')
    expect(resolveSkuAction('token', 'none')).toBe('purchase')
    expect(resolveSkuAction('basic', 'basic', sku({ type: 2 }))).toBe('current')
    expect(resolveSkuAction('pro', 'pro', sku({ type: 2 }))).toBe('current')
    expect(resolveSkuAction('basic', 'basic', sku({ type: 1, membershipType: 1 }))).toBe('purchase')
    expect(resolveSkuAction('pro', 'pro', sku({ type: 1, membershipType: 4 }))).toBe('purchase')
    expect(resolveSkuAction('pro', 'pro', sku({ type: 1, membershipType: 100 }))).toBe('current')
    expect(resolveSkuAction('basic', 'pro', sku({ type: 1, membershipType: 1 }))).toBe('included')
  })

  it('routes a full-storage prompt by plan tier', () => {
    expect(isOfficialStorageFull({ currentFileLength: 100, maxFileLength: 100 })).toBe(true)
    expect(isOfficialStorageFull({ currentFileLength: 99, maxFileLength: 100 })).toBe(false)
    expect(resolveStorageFullAction('none')).toBe('join')
    expect(resolveStorageFullAction('basic')).toBe('upgrade')
    expect(resolveStorageFullAction('pro')).toBe('freeSpace')
  })

  it('formats a monthly average for non-monthly memberships', () => {
    expect(resolveSkuPeriodMonths(sku({ membershipType: 2 }))).toBe(3)
    expect(resolveSkuPeriodMonths(sku({ membershipType: 4 }))).toBe(12)
    expect(shouldShowSkuMonthlyAverage(sku({ membershipType: 1 }), 'basic')).toBe(false)
    expect(shouldShowSkuMonthlyAverage(sku({ membershipType: 4, currentPrice: 108 }), 'pro')).toBe(true)
    expect(shouldShowSkuMonthlyAverage(sku({ membershipType: 4 }), 'token')).toBe(false)
    expect(shouldShowSkuMonthlyAverage(sku({ membershipType: 100 }), 'pro')).toBe(false)
    expect(formatSkuMonthlyAveragePrice(sku({ currencySymbol: '¥', currentPrice: 108, membershipType: 4 }))).toBe(
      '¥9',
    )
    expect(formatSkuMonthlyAveragePrice(sku({ currencySymbol: '¥', currentPrice: 99, membershipType: 4 }))).toBe(
      '¥8.25',
    )
  })

  it('formats price and extra description lines', () => {
    expect(formatSkuPrice(sku({ currencySymbol: '¥', currentPrice: 12 }))).toBe('¥12')
    expect(shouldShowSkuMarketPrice(sku({ currentPrice: 12, marketPrice: 28 }))).toBe(true)
    expect(shouldShowSkuMarketPrice(sku({ currentPrice: 12, marketPrice: 12 }))).toBe(false)
    expect(shouldShowSkuMarketPrice(sku({ currentPrice: 12, marketPrice: 8 }))).toBe(false)
    expect(shouldShowSkuMarketPrice(sku({ currentPrice: 12 }))).toBe(false)
    expect(formatSkuMarketPrice(sku({ currencySymbol: '¥', marketPrice: 28 }))).toBe('¥28')
    expect(formatSkuMarketPrice(sku({ currencySymbol: '¥' }))).toBe('')
    expect(formatSkuExtraDescription('a\\nb\\r\\nc')).toBe('a\nb\nc')
    expect(skuBenefitLines(sku({ extraDescription: 'one\\n\\ntwo' }))).toEqual(['one', 'two'])
    expect(attachSkuGoods(sku({ id: 'x' }), { id: 9, goodsType: 3 }).goodsType).toBe(3)
    expect(
      attachSkuGoods(sku({ id: 'x' }), { id: 9, goodsType: 3, serviceKind: 'pro' }).serviceKind,
    ).toBeUndefined()
    expect(
      attachSkuGoods(sku({ id: 'x', serviceKind: 'basic' }), { id: 9, serviceKind: 'pro' }).serviceKind,
    ).toBe('basic')
  })
})

describe('plan request language', () => {
  afterEach(() => {
    setHostContext(undefined as never)
  })

  it('uses the device language and ignores the selected UI language', () => {
    setHostContext({
      device: { getLanguage: () => 'zh-cn' },
      settings: { appearance: { language: 'en-us' } },
    } as never)
    expect(resolvePlanRequestLanguage()).toBe('zh-cn')
  })

  it('falls back to en-us when the host or device language is missing', () => {
    setHostContext(undefined as never)
    expect(resolvePlanRequestLanguage()).toBe('en-us')
    setHostContext({
      device: { getLanguage: () => '   ' },
    } as never)
    expect(resolvePlanRequestLanguage()).toBe('en-us')
  })
})

describe('plan catalog and checkout helpers', () => {
  it('loads itemList from /reader/vip/search', async () => {
    const get = vi.fn(async () => ({
      success: true,
      data: {
        itemList: [
          { id: 3, skus: [{ id: 's1', isOnShelf: 1, title: 'Basic', serviceKind: 'basic' }] },
        ],
      },
    }))
    await expect(searchVipPlans({ get } as never, 'zh-cn')).resolves.toMatchObject({
      skus: [{ id: 's1', goodsId: '3', serviceKind: 'basic' }],
    })
    expect(get).toHaveBeenCalledTimes(2)
    expect(get).toHaveBeenCalledWith(
      '/reader/vip/search',
      { LocaleLanguge: 'zh-cn', localeLanguage: 'zh-cn', goodsType: 3 },
      true,
    )
    expect(get).toHaveBeenCalledWith(
      '/reader/vip/search',
      { LocaleLanguge: 'zh-cn', localeLanguage: 'zh-cn', goodsType: 6 },
      true,
    )
  })

  it('throws when the search API fails', async () => {
    const get = async () => ({ success: false, description: 'denied' })
    await expect(searchVipPlans({ get } as never, 'en-us')).rejects.toThrow('denied')
  })

  it('lists checkout platforms and reports host payment availability', () => {
    expect(listCheckoutPlatforms('zh-CN')).toEqual(['alipay', 'paypal'])
    expect(listCheckoutPlatforms('en-US')).toEqual(['alipay', 'paypal'])
    setHostContext({} as never)
    expect(canCheckout()).toBe(false)
    setHostContext({ payment: { purchase: vi.fn() } } as never)
    expect(canCheckout()).toBe(true)
    expect(isCheckoutFailed({ status: 'failed' })).toBe(true)
    expect(isCheckoutFailed({ status: 'pending' })).toBe(false)
    setHostContext({
      appConfig: { payment: { platforms: ['alipay', 'wechatpay', 'paypal'] } },
    } as never)
    expect(listCheckoutPlatforms('zh-CN')).toEqual(['alipay', 'wechatpay', 'paypal'])
    expect(listCheckoutPlatforms('en-US')).toEqual(['alipay', 'wechatpay', 'paypal'])
    setHostContext({
      appConfig: { payment: { platforms: ['paypal'] } },
    } as never)
    expect(listCheckoutPlatforms('zh-CN')).toEqual(['paypal'])
    setHostContext({
      payment: { purchase: vi.fn(), isNative: true },
      device: { getOS: () => 'ios', getHostType: () => 'native' },
      appConfig: { payment: { platforms: ['alipay', 'wechatpay'] } },
    } as never)
    expect(listCheckoutPlatforms('zh-CN')).toEqual(['applepay'])
    setHostContext({
      payment: { purchase: vi.fn() },
      appWindow: {},
      device: { getOS: () => 'macos', getHostType: () => 'native' },
      appConfig: { payment: { platforms: ['alipay', 'paypal'] } },
    } as never)
    expect(listCheckoutPlatforms('en-US')).toEqual(['alipay', 'paypal'])
    setHostContext({
      payment: { purchase: vi.fn(), isNative: true },
      appWindow: {},
      device: { getOS: () => 'macos', getHostType: () => 'native' },
      appConfig: { payment: { platforms: ['alipay', 'paypal'] } },
    } as never)
    expect(listCheckoutPlatforms('en-US')).toEqual(['applepay'])
    setHostContext({
      payment: { purchase: vi.fn(), isNative: true },
      device: { getOS: () => 'android' },
      appConfig: {
        apiSettings: { appId: 15 },
        payment: { platforms: ['alipay', 'wechatpay'] },
      },
    } as never)
    expect(listCheckoutPlatforms('zh-CN')).toEqual(['googlepay'])
    setHostContext({
      payment: { purchase: vi.fn(), isNative: true },
      device: { getOS: () => 'harmonyos', getHostType: () => 'native' },
      appConfig: { payment: { platforms: ['alipay', 'wechatpay'] } },
    } as never)
    expect(listCheckoutPlatforms('zh-CN')).toEqual(['huaweipay'])
    setHostContext({
      payment: { purchase: vi.fn(), isNative: true },
      device: { getOS: () => 'android' },
      appConfig: {
        apiSettings: { appId: 2 },
        payment: { platforms: ['alipay', 'wechatpay'] },
      },
    } as never)
    expect(listCheckoutPlatforms('zh-CN')).toEqual(['alipay', 'wechatpay'])
    setHostContext({
      payment: { purchase: vi.fn() },
      device: { getOS: () => 'macos' },
      appConfig: { payment: { platforms: ['paypal'] } },
    } as never)
    expect(listCheckoutPlatforms('en-US')).toEqual(['paypal'])
    setHostContext(undefined as never)
  })

  it('reads storage and token labels for the status card', () => {
    const status = readPlanStatus({
      isVip: 1,
      availableAITokenCount: 12800,
      currentFileLength: 1024,
      maxFileLength: 2048,
      vipState: { purchasetype: 2, expired: false, title: '同步', endTime: new Date('2026-10-13') },
    } as User)
    expect(status.tier).toBe('basic')
    expect(status.hasSubscription).toBe(true)
    expect(status.tokenLabel).toBe('12.8K')
    expect(status.storageLabel).toContain('/')
    expect(status.isBuyHighlighted).toBe(false)
    expect(readPlanStatus({ availableAITokenCount: 10_000 } as User).isBuyHighlighted).toBe(true)
    expect(readPlanStatus({ availableAITokenCount: 0 } as User).isBuyHighlighted).toBe(true)
    expect(readPlanStatus({} as User).isBuyHighlighted).toBe(false)
  })
})
