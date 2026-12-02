import { asApiResult } from '@/account'
import type { IApiClient, SimpleDataList } from '@/network'

export type Order = {
  title?: string
  payStatus?: number
  status?: number
  goodsType?: number
  purchasetype?: number
  paymentPlatform?: string
  currency?: string
  currencySymbol?: string
  totalMoney?: number
  id?: string | number
  payOrderId?: string
  createTime?: Date | string
  payTime?: Date | string
}

export type TranslateText = {
  key: string
  fallback: string
}

export type PayStatusKind = 'failed' | 'finished' | 'unpaid' | 'refund' | 'pending'

export type PayStatusTone = 'success' | 'danger' | 'muted'

const dash: TranslateText = { key: 'userCenter.orderDash', fallback: '-' }

export const payStatusText: Record<PayStatusKind, TranslateText> = {
  failed: { key: 'userCenter.orderStatusFailed', fallback: 'Pay failed' },
  finished: { key: 'userCenter.orderStatusFinished', fallback: 'Finished' },
  unpaid: { key: 'userCenter.orderStatusUnpaid', fallback: 'Not paid' },
  refund: { key: 'userCenter.orderStatusRefund', fallback: 'Refund' },
  pending: { key: 'userCenter.orderStatusPending', fallback: 'Wait pay' },
}

const paymentPlatformText: Record<string, TranslateText> = {
  alipay: { key: 'userCenter.orderPayAlipay', fallback: 'Alipay' },
  wechatpay: { key: 'userCenter.orderPayWechat', fallback: 'WeChat Pay' },
  paypal: { key: 'userCenter.orderPayPaypal', fallback: 'PayPal' },
  googlepay: { key: 'userCenter.orderPayGoogle', fallback: 'Google Pay' },
  applepay: { key: 'userCenter.orderPayApple', fallback: 'Apple Pay' },
  huaweipay: { key: 'userCenter.orderPayHuawei', fallback: 'Huawei Pay' },
}

const goodsTypeText: Record<number, TranslateText> = {
  1: { key: 'userCenter.orderGoodsPhysical', fallback: 'Physical' },
  2: { key: 'userCenter.orderGoodsDigital', fallback: 'Digital' },
  3: { key: 'userCenter.orderGoodsVip', fallback: 'Membership' },
  4: { key: 'userCenter.orderGoodsRecharge', fallback: 'Top-up' },
  5: { key: 'userCenter.orderGoodsLicense', fallback: 'License' },
  6: { key: 'userCenter.orderGoodsAiTraffic', fallback: 'Token pack' },
  7: { key: 'userCenter.orderGoodsStorage', fallback: 'Storage pack' },
}

const purchaseTypeText: Record<number, TranslateText> = {
  1: { key: 'userCenter.orderPurchaseOneTime', fallback: 'One-time' },
  2: { key: 'userCenter.orderPurchaseSubscription', fallback: 'Subscription' },
}

export const getPayStatusKind = (status?: number): PayStatusKind => {
  switch (status) {
    case 0:
      return 'failed'
    case 1:
      return 'finished'
    case 2:
      return 'unpaid'
    case 3:
      return 'refund'
    default:
      return 'pending'
  }
}

export const getPayStatusTone = (kind: PayStatusKind): PayStatusTone => {
  if (kind === 'finished') {
    return 'success'
  }
  if (kind === 'failed') {
    return 'danger'
  }
  return 'muted'
}

export const getPayStatusText = (status?: number): TranslateText =>
  payStatusText[getPayStatusKind(status)]

export const getPaymentPlatformText = (platform?: string): TranslateText => {
  if (!platform?.trim()) {
    return dash
  }
  return paymentPlatformText[platform] ?? { key: platform, fallback: platform }
}

export const getGoodsTypeText = (goodsType?: number): TranslateText => {
  if (goodsType == null) {
    return dash
  }
  return goodsTypeText[goodsType] ?? dash
}

export const getPurchaseTypeText = (purchasetype?: number): TranslateText => {
  if (purchasetype == null) {
    return dash
  }
  return purchaseTypeText[purchasetype] ?? dash
}

export const formatOrderMoney = (money?: number) => {
  if (money === undefined || money === null || !Number.isFinite(money)) {
    return '0.00'
  }
  return money.toFixed(2)
}

export const formatOrderAmount = (order: Pick<Order, 'currency' | 'currencySymbol' | 'totalMoney'>) => ({
  currency: order.currency?.trim() || '',
  symbol: order.currencySymbol?.trim() || '¥',
  amount: formatOrderMoney(order.totalMoney),
})

export const getOrderId = (id?: string | number) => {
  if (id == null) {
    return ''
  }
  return String(id).trim()
}

export const getOrderKey = (order: Order, index: number) => getOrderId(order.id) || `order-${index}`

export const ORDER_PAGE_SIZE = 100

export type OrderSearchResult = {
  items: Order[]
  totalPage: number
}

const readTotalPage = (value: unknown) => {
  const total = Number(value)
  if (!Number.isFinite(total) || total < 1) {
    return 1
  }
  return Math.floor(total)
}

export const searchOrders = async (apiClient: IApiClient, page: number): Promise<OrderSearchResult> => {
  const result = asApiResult<SimpleDataList<Order>>(
    await apiClient.get('/reader/order/search', { ps: ORDER_PAGE_SIZE, cp: page }, true),
  )
  if (!result?.success) {
    throw new Error(result?.description || result?.message || 'Could not load orders')
  }
  return {
    items: result.data?.itemList ?? [],
    totalPage: readTotalPage(result.data?.totalPage),
  }
}
