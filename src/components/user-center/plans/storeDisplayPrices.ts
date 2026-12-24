import { ref } from 'vue'
import type { StoreDisplayPrice } from '@/payment/types'
import type { ICheckout } from '@/user-center/plans/ICheckout'
import type { PlanSku } from '@/user-center/plans/planTypes'
import { toIapProducts } from '@/user-center/plans/toIapProducts'

export const storeDisplayPrices = ref<Record<string, StoreDisplayPrice>>({})

export const resetStoreDisplayPrices = () => {
  storeDisplayPrices.value = {}
}

export const loadStoreDisplayPrices = async (checkout: ICheckout, skus: PlanSku[]) => {
  if (!checkout.mustUseApplePay() && !checkout.mustUseGooglePay() && !checkout.mustUseHuaweiPay()) {
    return
  }
  const products = toIapProducts(skus)
  if (!products.length) {
    return
  }
  const requested = new Set(products.map((item) => item.productId))
  let listed: StoreDisplayPrice[]
  try {
    const platform = checkout.mustUseGooglePay()
      ? 'googlepay'
      : checkout.mustUseHuaweiPay()
        ? 'huaweipay'
        : 'applepay'
    listed = await checkout.listStorePrices(products, platform)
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
