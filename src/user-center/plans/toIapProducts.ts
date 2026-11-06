import type { PaymentCatalogProduct } from '@/payment/types'
import { SKU_TYPE, type PlanSku } from './planTypes'

export const toIapProducts = (items: PlanSku[]): PaymentCatalogProduct[] =>
  items
    .filter((item) => item.planId)
    .map((item) => ({
      productId: item.planId as string,
      buyType: item.type === SKU_TYPE.subscription ? 'subscription' : 'onetime-purchase',
      useType: 'consumable',
    }))
