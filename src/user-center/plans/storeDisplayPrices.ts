import { ref } from 'vue'
import { getHostContext, hasHostContext } from '@/hostContext'
import type { StoreDisplayPrice } from '@/payment/types'
import { mustUseApplePay, mustUseGooglePay, mustUseHuaweiPay } from './checkout'
import { resolveSkuPeriodMonths, type PlanSku } from './planTypes'
import { toIapProducts } from './toIapProducts'

export const storeDisplayPrices = ref<Record<string, StoreDisplayPrice>>({})

export const resetStoreDisplayPrices = () => {
  storeDisplayPrices.value = {}
}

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

export const loadStoreDisplayPrices = async (skus: PlanSku[]) => {
  if (!hasHostContext() || (!mustUseApplePay() && !mustUseGooglePay() && !mustUseHuaweiPay())) {
    return
  }
  const listStorePrices = getHostContext().payment?.listStorePrices
  if (!listStorePrices) {
    return
  }
  const products = toIapProducts(skus)
  if (!products.length) {
    return
  }
  const requested = new Set(products.map((item) => item.productId))
  let listed: StoreDisplayPrice[] = []
  try {
    const platform = mustUseGooglePay() ? 'googlepay' : mustUseHuaweiPay() ? 'huaweipay' : 'applepay'
    listed = await listStorePrices(products, platform)
  } catch {
    listed = []
  }
  const next = { ...storeDisplayPrices.value }
  for (const productId of requested) {
    delete next[productId]
  }
  for (const item of listed) {
    const productId = item?.productId?.trim()
    const formattedPrice = item?.formattedPrice?.trim()
    if (!productId || !formattedPrice || !requested.has(productId)) {
      continue
    }
    next[productId] = {
      productId,
      formattedPrice,
      ...(item.amount != null && Number.isFinite(item.amount) ? { amount: item.amount } : {}),
      ...(item.currencyCode?.trim() ? { currencyCode: item.currencyCode.trim() } : {}),
    }
  }
  storeDisplayPrices.value = next
}
