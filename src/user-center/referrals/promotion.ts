import { asApiResult } from '@/account'
import type { IApiClient, SimpleDataList } from '@/network'

export type PromotionCodeItem = {
  code?: string
  isDefault?: number
  status?: string
  tier?: string
  buyerDiscountRate?: number
  promoterCommissionRate?: number
}

export type PromotionCurrencySummary = {
  currencySymbol?: string
  orderCount?: number
  earningsAmount?: number
  pendingAmount?: number
  confirmedAmount?: number
}

export type PromotionRecentDay = {
  date?: string
  currencySymbol?: string
  earningsAmount?: number
  orderCount?: number
}

export type PromotionPayoutTotal = {
  currencySymbol?: string
  amount?: number
}

export type PromotionSummary = {
  orderCount?: number
  currencySymbol?: string
  earningsAmount?: number
  pendingAmount?: number
  confirmedAmount?: number
  currencies?: PromotionCurrencySummary[]
  recentDays?: PromotionRecentDay[]
  paidCurrencies?: PromotionPayoutTotal[]
  processingCurrencies?: PromotionPayoutTotal[]
}

export type PromotionTrendDay = {
  dateKey: string
  date: Date
  amount: number
  orderCount: number
}

export type PromotionOrderPage = {
  recordCount: number
  items: PromotionOrder[]
}

export type PromotionMine = {
  joined?: boolean
  defaultBuyerDiscountRate?: number
  defaultPromoterCommissionRate?: number
  codes?: PromotionCodeItem[]
  summary?: PromotionSummary
}

export type PromotionOrder = {
  id?: number | string
  title?: string
  payTime?: Date | string
  createTime?: Date | string
  totalMoney?: number
  currencySymbol?: string
  discountAmount?: number
  commissionAmount?: number
  commissionStatus?: string
  commissionConfirmTime?: Date | string
  promotionCode?: string
}

export type PromotionResolve = {
  buyerDiscountRate?: number
  originalAmount?: number
  payAmount?: number
}

export type PromotionPayoutPlatformName = 'alipay' | 'alipaybiz' | 'bank' | 'paypal'

export type PromotionPayoutAccount = {
  platform?: string
  account?: string
  accountName?: string
  idNumber?: string
  creditCode?: string
  bankName?: string
  minPayoutAmount?: number
  settlementCurrency?: string
  settlementCurrencySymbol?: string
}

export type PromotionBalance = {
  currency?: string
  currencySymbol?: string
  availableAmount?: number
}

export type PromotionSettlementLine = {
  currency?: string
  currencySymbol?: string
  sourceAmount?: number
  exchangeRate?: number
  convertedAmount?: number
}

export type PromotionSettlementRecord = {
  id?: number | string
  amount?: number
  currencySymbol?: string
  platform?: string
  account?: string
  status?: string
  paidTime?: string
  createTime?: string
  lines?: PromotionSettlementLine[]
}

const readError = (result: { description?: string; message?: string } | null | undefined, fallback: string) =>
  result?.description || result?.message || fallback

export const fetchPromotionMine = async (apiClient: IApiClient): Promise<PromotionMine> => {
  const result = asApiResult<PromotionMine>(await apiClient.get('/reader/promotion/mine', {}, true))
  if (!result?.success || !result.data) {
    throw new Error(readError(result, 'Could not load promotion'))
  }
  return result.data
}

export const joinPromotion = async (apiClient: IApiClient, inviterCode?: string): Promise<PromotionMine> => {
  const code = inviterCode?.trim()
  const result = asApiResult<PromotionMine>(
    await apiClient.post('/reader/promotion/join', code ? { inviterCode: code } : {}, true),
  )
  if (!result?.success || !result.data) {
    throw new Error(readError(result, 'Could not join promotion'))
  }
  return result.data
}

export const PROMOTION_ORDER_PAGE_SIZE = 50

export const fetchPromotionOrders = async (
  apiClient: IApiClient,
  cp = 1,
  ps = PROMOTION_ORDER_PAGE_SIZE,
): Promise<PromotionOrderPage> => {
  const result = asApiResult<SimpleDataList<PromotionOrder>>(
    await apiClient.get('/reader/promotion/orders', { ps, cp }, true),
  )
  if (!result?.success) {
    throw new Error(readError(result, 'Could not load promotion orders'))
  }
  return {
    recordCount: result.data?.recordCount ?? 0,
    items: result.data?.itemList ?? [],
  }
}

const PROMOTION_TREND_DAY_COUNT = 7

const toFiniteAmount = (value?: number) => {
  const next = Number(value)
  return Number.isFinite(next) ? next : 0
}

const parseCalendarDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) {
    return null
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null
  }
  return date
}

const formatCalendarKey = (date: Date) => {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export const buildPromotionTrend = (
  rows: PromotionRecentDay[] | undefined,
  currencySymbol: string,
  now = new Date(),
): PromotionTrendDay[] => {
  const symbol = currencySymbol.trim()
  const byDate = new Map<string, { amount: number; orderCount: number }>()
  for (const row of rows ?? []) {
    if ((row.currencySymbol ?? '').trim() !== symbol) {
      continue
    }
    const dateKey = (row.date ?? '').trim()
    if (!parseCalendarDate(dateKey)) {
      continue
    }
    const current = byDate.get(dateKey) ?? { amount: 0, orderCount: 0 }
    current.amount += toFiniteAmount(row.earningsAmount)
    current.orderCount += toFiniteAmount(row.orderCount)
    byDate.set(dateKey, current)
  }

  const latestKey = [...byDate.keys()].sort().at(-1)
  const end = (latestKey ? parseCalendarDate(latestKey) : null)
    ?? new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const days: PromotionTrendDay[] = []
  for (let offset = PROMOTION_TREND_DAY_COUNT - 1; offset >= 0; offset -= 1) {
    const date = new Date(end.getFullYear(), end.getMonth(), end.getDate() - offset)
    const dateKey = formatCalendarKey(date)
    const hit = byDate.get(dateKey)
    days.push({
      dateKey,
      date,
      amount: hit?.amount ?? 0,
      orderCount: hit?.orderCount ?? 0,
    })
  }
  return days
}

export const resolvePromotionCode = async (
  apiClient: IApiClient,
  promotionCode: string,
  goodsId: string,
  skuId: string,
  paymentPlatform?: string,
): Promise<PromotionResolve> => {
  const result = asApiResult<PromotionResolve>(
    await apiClient.post(
      '/reader/promotion/resolve',
      {
        promotionCode,
        goodsId,
        skuId,
        paymentPlatform: paymentPlatform?.trim() || undefined,
      },
      true,
    ),
  )
  if (!result?.success || !result.data) {
    throw new Error(readError(result, 'promotion_invalid'))
  }
  return result.data
}

export const fetchPayoutAccount = async (apiClient: IApiClient): Promise<PromotionPayoutAccount | null> => {
  const result = asApiResult<{ account?: PromotionPayoutAccount | null }>(
    await apiClient.get('/reader/promotion/payoutaccount', {}, true),
  )
  if (!result?.success) {
    throw new Error(readError(result, 'Could not load payout account'))
  }
  return result.data?.account ?? null
}

export const savePayoutAccount = async (
  apiClient: IApiClient,
  input: {
    platform: PromotionPayoutPlatformName
    account: string
    accountName?: string
    idNumber?: string
    creditCode?: string
    bankName?: string
    minPayoutAmount: number
  },
): Promise<PromotionPayoutAccount> => {
  const result = asApiResult<PromotionPayoutAccount>(
    await apiClient.post('/reader/promotion/savepayoutaccount', input, true),
  )
  if (!result?.success || !result.data) {
    throw new Error(readError(result, 'Could not save payout account'))
  }
  return result.data
}

export const fetchCommissionBalances = async (apiClient: IApiClient): Promise<PromotionBalance[]> => {
  const result = asApiResult<PromotionBalance[]>(
    await apiClient.get('/reader/promotion/commissionbalances', {}, true),
  )
  if (!result?.success) {
    throw new Error(readError(result, 'Could not load balances'))
  }
  return result.data ?? []
}

export const fetchPromotionSettlements = async (apiClient: IApiClient): Promise<PromotionSettlementRecord[]> => {
  const result = asApiResult<SimpleDataList<PromotionSettlementRecord>>(
    await apiClient.get('/reader/promotion/settlements', { ps: 100, cp: 1 }, true),
  )
  if (!result?.success) {
    throw new Error(readError(result, 'Could not load payouts'))
  }
  return result.data?.itemList ?? []
}

export const formatPromotionPercent = (rate?: number) => {
  if (rate == null || !Number.isFinite(rate)) {
    return ''
  }
  const percent = Math.round(rate * 1000) / 10
  return Number.isInteger(percent) ? `${percent}%` : `${percent.toFixed(1)}%`
}

export const formatPromotionMoney = (amount?: number, symbol = '¥') => {
  const value = amount == null || !Number.isFinite(amount) ? 0 : amount
  return `${symbol}${value.toFixed(2)}`
}
