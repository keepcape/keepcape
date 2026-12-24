import type { StoreDisplayPrice } from '@/payment/types'
import { resolveSkuPeriodMonths, type PlanSku } from './planTypes'

export const formatStoreMonthlyAverage = (
  sku: PlanSku,
  price: Pick<StoreDisplayPrice, 'amount' | 'currencyCode'>,
  locale?: string,
) => {
  const months = resolveSkuPeriodMonths(sku)
  const amount = price.amount
  const currencyCode = price.currencyCode?.trim()
  if (months == null || months <= 1 || amount == null || !Number.isFinite(amount) || !currencyCode) {
    return ''
  }
  try {
    return new Intl.NumberFormat(locale || undefined, {
      style: 'currency',
      currency: currencyCode,
    }).format(amount / months)
  } catch {
    return ''
  }
}
