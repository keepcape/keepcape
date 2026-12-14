import { formatFileSize } from '@foxycape/core/kernal/common/data'
import type { User } from '@/user/types'
import { formatTokenAmount } from '../aiUsage'

export type PlanServiceKind = 'basic' | 'pro' | 'token'

export const ORDER_GOODS_TYPE = {
  physical: 1,
  digitalContent: 2,
  vip: 3,
  topup: 4,
  license: 5,
  aiTrafficPack: 6,
  storagePack: 7,
} as const

export type UserPlanTier = 'none' | 'basic' | 'pro'

export type PlanSkuAction = 'subscribe' | 'upgrade' | 'purchase' | 'current' | 'included'

export type StorageFullAction = 'join' | 'upgrade' | 'freeSpace'

export type PlanSku = {
  id?: string
  goodsId?: string
  planId?: string
  title?: string
  description?: string
  extraDescription?: string
  badge?: string
  currency?: string
  currencySymbol?: string
  currentPrice?: number
  marketPrice?: number
  type?: number
  goodsType?: number
  membershipType?: number
  periodSeconds?: number
  periodDescription?: string
  permanently?: number
  isOnShelf?: number
  isDefault?: number
  includesAITokenCount?: number
  storageSpaceSize?: number
  serviceKind?: PlanServiceKind | string
  order?: number
}

export type PlanGoods = {
  id?: string | number
  goodsType?: number
  serviceKind?: PlanServiceKind | string
  skus?: PlanSku[]
}

export type PlanCatalog = {
  goods: PlanGoods[]
  skus: PlanSku[]
}

export type GroupedPlanSkus = {
  basic: PlanSku[]
  pro: PlanSku[]
  tokens: PlanSku[]
}

export const SKU_TYPE = {
  purchase: 1,
  subscription: 2,
} as const

export const MEMBERSHIP_TYPE = {
  month: 1,
  quarter: 2,
  halfYear: 3,
  year: 4,
  lifetime: 100,
} as const

export const PLAN_BILLING_PERIODS = ['month', 'quarter', 'year'] as const

export type PlanBillingPeriod = (typeof PLAN_BILLING_PERIODS)[number]

export const PLAN_TAB_SKU_THRESHOLD = 3

export type NamedTranslate = (key: string, fallback: string, named?: Record<string, string>) => string

export type PeriodLabelText = {
  key: string
  fallback: string
}

export type TranslateText = {
  key: string
  fallback: string
}

const PRO_MEMBERSHIP_TYPES = new Set([10, 11, 12])

const asServiceKind = (value?: string): PlanServiceKind | undefined => {
  const next = value?.toString().trim().toLowerCase()
  if (next === 'basic' || next === 'sync') {
    return 'basic'
  }
  if (next === 'pro' || next === 'plus') {
    return 'pro'
  }
  if (next === 'token') {
    return 'token'
  }
  return undefined
}

export const isSkuOnShelf = (sku: PlanSku) => sku.isOnShelf == null || sku.isOnShelf === 1

export const isPaidPlanTier = (tier: UserPlanTier) => tier === 'basic' || tier === 'pro'

export const resolveServiceKind = (sku: PlanSku): PlanServiceKind => {
  const explicit = asServiceKind(sku.serviceKind)
  if (explicit) {
    return explicit
  }
  if (
    sku.goodsType === ORDER_GOODS_TYPE.topup ||
    sku.goodsType === ORDER_GOODS_TYPE.aiTrafficPack
  ) {
    return 'token'
  }
  const tokenCount = sku.includesAITokenCount ?? 0
  if (sku.goodsType !== ORDER_GOODS_TYPE.vip && sku.type === SKU_TYPE.purchase && tokenCount > 0) {
    return 'token'
  }
  if (tokenCount > 0 || (sku.membershipType != null && PRO_MEMBERSHIP_TYPES.has(sku.membershipType))) {
    return 'pro'
  }
  return 'basic'
}

/** Membership kind shown next to the plan title. Token and unknown kinds stay hidden. */
export const resolveVisibleServiceKind = (user?: User): 'basic' | 'pro' | undefined => {
  const explicit = asServiceKind(user?.planTier ?? user?.vipState?.serviceKind)
  if (explicit === 'basic' || explicit === 'pro') {
    return explicit
  }
  return undefined
}

export const resolveUserPlanTier = (user?: User): UserPlanTier => {
  if (!user || user.isVip !== 1 || user.vipState?.expired) {
    return 'none'
  }
  const explicit = asServiceKind(user.planTier ?? user.vipState?.serviceKind)
  if (explicit === 'basic' || explicit === 'pro') {
    return explicit
  }
  const title = user.vipState?.title?.trim().toLowerCase() ?? ''
  if (!title) {
    return 'basic'
  }
  if (/(plus|pro|ai|阅读增强|閱讀增強)/i.test(title)) {
    return 'pro'
  }
  if (/(basic|sync|同步)/i.test(title)) {
    return 'basic'
  }
  return 'basic'
}

export const getPlanTitleText = (tier: UserPlanTier, user?: User): TranslateText | { custom: string } => {
  const custom = user?.vipState?.title?.trim()
  if (tier !== 'none' && custom) {
    return { custom }
  }
  if (tier === 'pro') {
    return { key: 'userCenter.planPro', fallback: 'Pro' }
  }
  if (tier === 'basic') {
    return { key: 'userCenter.planBasic', fallback: 'Basic' }
  }
  return { key: 'userCenter.freePlan', fallback: 'Free' }
}

export const attachSkuGoods = (sku: PlanSku, goods: PlanGoods): PlanSku => ({
  ...sku,
  goodsId: sku.goodsId || (goods.id != null ? String(goods.id) : undefined),
  goodsType: sku.goodsType ?? goods.goodsType,
  serviceKind: sku.serviceKind,
})

export const flattenPlanSkus = (goods: PlanGoods[]): PlanSku[] =>
  goods.flatMap((item) => (item.skus ?? []).filter(isSkuOnShelf).map((sku) => attachSkuGoods(sku, item)))

const comparePlanSkuOrder = (left: PlanSku, right: PlanSku) => (right.order ?? 0) - (left.order ?? 0)

const sortPlanSkus = (skus: PlanSku[]) => [...skus].sort(comparePlanSkuOrder)

export const groupPlanSkus = (skus: PlanSku[]): GroupedPlanSkus => {
  const grouped: GroupedPlanSkus = { basic: [], pro: [], tokens: [] }
  for (const sku of skus.filter(isSkuOnShelf)) {
    if (sku.goodsType === ORDER_GOODS_TYPE.storagePack) {
      continue
    }
    const kind = resolveServiceKind(sku)
    if (kind === 'token') {
      grouped.tokens.push(sku)
    } else if (kind === 'pro') {
      grouped.pro.push(sku)
    } else {
      grouped.basic.push(sku)
    }
  }
  grouped.basic.sort(comparePlanSkuOrder)
  grouped.pro.sort(comparePlanSkuOrder)
  grouped.tokens.sort(comparePlanSkuOrder)
  return grouped
}

export const pickSubscriptionSku = (skus: PlanSku[]): PlanSku | undefined =>
  skus.find((sku) => sku.membershipType === MEMBERSHIP_TYPE.month) ?? skus[0]

export const listMembershipSkus = (skus: PlanSku[]) => {
  const grouped = groupPlanSkus(skus)
  return sortPlanSkus([...grouped.basic, ...grouped.pro])
}

export const resolveSkuBillingPeriod = (sku: PlanSku): PlanBillingPeriod => {
  const membershipType = sku.membershipType
  if (membershipType === MEMBERSHIP_TYPE.quarter || membershipType === MEMBERSHIP_TYPE.halfYear) {
    return 'quarter'
  }
  if (membershipType === MEMBERSHIP_TYPE.year || membershipType === MEMBERSHIP_TYPE.lifetime) {
    return 'year'
  }
  return 'month'
}

export const groupMembershipSkusByPeriod = (skus: PlanSku[]) => {
  const grouped: Record<PlanBillingPeriod, PlanSku[]> = {
    month: [],
    quarter: [],
    year: [],
  }
  for (const sku of listMembershipSkus(skus)) {
    grouped[resolveSkuBillingPeriod(sku)].push(sku)
  }
  return grouped
}

export const listAvailableBillingPeriods = (skus: PlanSku[]) =>
  PLAN_BILLING_PERIODS.filter((period) => groupMembershipSkusByPeriod(skus)[period].length > 0)

export const shouldUsePeriodTabs = (skus: PlanSku[]) =>
  listMembershipSkus(skus).length > PLAN_TAB_SKU_THRESHOLD

export const resolveSkuBuyKind = (sku: PlanSku): 'subscribe' | 'purchase' =>
  sku.type === SKU_TYPE.subscription ? 'subscribe' : 'purchase'

export const resolveSkuPeriodLabel = (sku: PlanSku, kind: PlanServiceKind): PeriodLabelText => {
  if (kind === 'token') {
    return { key: 'userCenter.plansOneTime', fallback: 'one-time' }
  }
  const custom = sku.periodDescription?.trim()
  if (custom) {
    return { key: '', fallback: custom }
  }
  if (sku.membershipType === MEMBERSHIP_TYPE.quarter) {
    return { key: 'userCenter.plansPerQuarter', fallback: 'quarter' }
  }
  if (sku.membershipType === MEMBERSHIP_TYPE.halfYear) {
    return { key: 'userCenter.plansPerHalfYear', fallback: 'half-year' }
  }
  if (sku.membershipType === MEMBERSHIP_TYPE.year) {
    return { key: 'userCenter.plansPerYear', fallback: 'year' }
  }
  if (sku.membershipType === MEMBERSHIP_TYPE.lifetime) {
    return { key: 'userCenter.plansLifetime', fallback: 'lifetime' }
  }
  return { key: 'userCenter.plansPerMonth', fallback: 'month' }
}

export const isOfficialStorageFull = (user?: {
  currentFileLength?: number
  maxFileLength?: number
}) => {
  if (!user) {
    return false
  }
  const used = Number(user.currentFileLength)
  const max = Number(user.maxFileLength)
  if (!Number.isFinite(used) || !Number.isFinite(max) || max <= 0) {
    return false
  }
  return used >= max
}

export const resolveStorageFullAction = (tier: UserPlanTier): StorageFullAction => {
  if (tier === 'none') {
    return 'join'
  }
  if (tier === 'basic') {
    return 'upgrade'
  }
  return 'freeSpace'
}

const isLifetimeSku = (sku?: PlanSku) => sku?.membershipType === MEMBERSHIP_TYPE.lifetime

const canRepurchaseCurrentSku = (sku?: PlanSku) =>
  sku != null && resolveSkuBuyKind(sku) === 'purchase' && !isLifetimeSku(sku)

const currentOrRepurchase = (sku?: PlanSku): PlanSkuAction =>
  canRepurchaseCurrentSku(sku) ? 'purchase' : 'current'

export const resolveSkuAction = (
  kind: PlanServiceKind,
  tier: UserPlanTier,
  sku?: PlanSku,
): PlanSkuAction => {
  if (kind === 'token') {
    return 'purchase'
  }
  if (kind === 'basic') {
    if (tier === 'pro') {
      return 'included'
    }
    if (tier === 'basic') {
      return currentOrRepurchase(sku)
    }
    return 'subscribe'
  }
  if (tier === 'pro') {
    return currentOrRepurchase(sku)
  }
  if (tier === 'basic') {
    return 'upgrade'
  }
  return 'subscribe'
}

const PERIOD_MONTHS: Record<number, number> = {
  [MEMBERSHIP_TYPE.month]: 1,
  [MEMBERSHIP_TYPE.quarter]: 3,
  [MEMBERSHIP_TYPE.halfYear]: 6,
  [MEMBERSHIP_TYPE.year]: 12,
}

const APPROX_MONTH_SECONDS = 30 * 24 * 60 * 60

const skuCurrencySymbol = (sku: PlanSku) => sku.currencySymbol?.trim() || '¥'

const skuCurrentAmount = (sku: PlanSku) =>
  Number.isFinite(sku.currentPrice) ? Number(sku.currentPrice) : 0

const skuMarketAmount = (sku: PlanSku) =>
  Number.isFinite(sku.marketPrice) ? Number(sku.marketPrice) : undefined

const formatPriceAmount = (amount: number) => {
  const rounded = Math.round(amount * 100) / 100
  if (Number.isInteger(rounded)) {
    return String(rounded)
  }
  return rounded.toFixed(2)
}

export const resolveSkuPeriodMonths = (sku: PlanSku) => {
  const membershipType = sku.membershipType
  if (membershipType != null && membershipType in PERIOD_MONTHS) {
    return PERIOD_MONTHS[membershipType]
  }
  const seconds = Number(sku.periodSeconds)
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return undefined
  }
  const months = Math.round(seconds / APPROX_MONTH_SECONDS)
  return months > 0 ? months : undefined
}

export const shouldShowSkuMonthlyAverage = (sku: PlanSku, kind: PlanServiceKind) => {
  if (kind === 'token' || sku.membershipType === MEMBERSHIP_TYPE.lifetime) {
    return false
  }
  const months = resolveSkuPeriodMonths(sku)
  return months != null && months > 1
}

export const formatSkuPrice = (sku: PlanSku) => `${skuCurrencySymbol(sku)}${skuCurrentAmount(sku)}`

export const shouldShowSkuMarketPrice = (sku: PlanSku) => {
  const market = skuMarketAmount(sku)
  return market != null && market > skuCurrentAmount(sku)
}

export const formatSkuMarketPrice = (sku: PlanSku) => {
  const market = skuMarketAmount(sku)
  if (market == null) {
    return ''
  }
  return `${skuCurrencySymbol(sku)}${market}`
}

export const formatSkuMonthlyAveragePrice = (sku: PlanSku) => {
  const months = resolveSkuPeriodMonths(sku)
  if (months == null || months <= 1) {
    return ''
  }
  return `${skuCurrencySymbol(sku)}${formatPriceAmount(skuCurrentAmount(sku) / months)}`
}

export const formatSkuExtraDescription = (raw?: string) => {
  if (raw == null) {
    return ''
  }
  return String(raw)
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim()
}

export const skuBenefitLines = (sku: PlanSku) =>
  formatSkuExtraDescription(sku.extraDescription)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

export const resolveSkuTokenAmount = (sku: PlanSku) => {
  const tokens = Number(sku.includesAITokenCount)
  if (!Number.isFinite(tokens) || tokens <= 0) {
    return ''
  }
  return formatTokenAmount(tokens)
}

export const skuConcreteBenefitLines = (
  sku: PlanSku,
  t: NamedTranslate,
  options?: { omitTokens?: boolean },
) => {
  const lines: string[] = []
  const storage = Number(sku.storageSpaceSize)
  if (Number.isFinite(storage) && storage > 0) {
    lines.push(
      t('userCenter.plansBenefitStorage', 'Cloud storage: {size}', {
        size: formatFileSize(storage),
      }),
    )
  }
  if (!options?.omitTokens) {
    const tokens = resolveSkuTokenAmount(sku)
    if (tokens) {
      lines.push(
        t('userCenter.plansBenefitTokens', 'AI quota: {tokens}', {
          tokens,
        }),
      )
    }
  }
  return lines
}

export const skuDisplayBenefitLines = (
  sku: PlanSku,
  t: NamedTranslate,
  options?: { omitTokens?: boolean },
) => [...skuConcreteBenefitLines(sku, t, options), ...skuBenefitLines(sku)]
