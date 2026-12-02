import { asApiResult } from '@/account'
import { WebPayment } from '@/payment/WebPayment'
import type { PaymentCatalogProduct, PaymentPurchaseOptions, PayResult, StoreDisplayPrice } from '@/payment/types'
import { callHarmony } from './HarmonyBridge'

type HarmonyStorePrice = {
  productId?: string
  formattedPrice?: string
  amount?: number
  currencyCode?: string
}

type HarmonyPurchaseOutcome = {
  cancelled?: boolean
  purchaseOrderId?: string
  purchaseToken?: string
  jwsPurchaseOrder?: string
  productId?: string
  productType?: number
  developerPayload?: string
}

const harmonyBundleId = () => {
  const defined = globalThis as { __LHX_READER_BUNDLE_ID__?: string }
  const value = defined.__LHX_READER_BUNDLE_ID__?.trim()
  return value || 'com.keepcape.reader'
}

const purchaseTypeOf = (buyType: string | undefined, productType: number | undefined) => {
  if (buyType === 'subscription' || productType === 2) {
    return 2
  }
  return 1
}

const buyTypeOf = (product: PaymentCatalogProduct | undefined, productType: number | undefined) => {
  if (product?.buyType === 'subscription' || productType === 2) {
    return 'subscription'
  }
  return 'onetime-purchase'
}

export class HarmonyPay extends WebPayment {
  override async listStorePrices(products: PaymentCatalogProduct[] = []): Promise<StoreDisplayPrice[]> {
    const listed = await callHarmony<HarmonyStorePrice[]>('queryIapProducts', {
      productsJson: JSON.stringify(products),
    })
    return (listed ?? []).flatMap((item) => {
      const productId = item.productId?.trim() ?? ''
      const formattedPrice = item.formattedPrice?.trim() ?? ''
      if (!productId || !formattedPrice) {
        return []
      }
      const amount = item.amount
      const currencyCode = item.currencyCode?.trim()
      return [{
        productId,
        formattedPrice,
        ...(typeof amount === 'number' && Number.isFinite(amount) ? { amount } : {}),
        ...(currencyCode ? { currencyCode } : {}),
      }]
    })
  }

  async canNative(platform: string): Promise<boolean> {
    return platform === 'huaweipay'
  }

  override async purchase(
    platform: string,
    goodsId: string,
    skuId: string,
    options?: PaymentPurchaseOptions,
  ): Promise<PayResult> {
    if (platform !== 'huaweipay') {
      throw new Error(`Unsupported platform ${platform}`)
    }
    const productId = options?.productId?.trim()
    if (!productId) {
      throw new Error('缺少华为商品号')
    }
    this.cancel()
    this.cancelCheck = false
    const orderId = await this.prepareOrder('huaweipay', goodsId, skuId)
    const buyType = options?.buyType === 'subscription' ? 'subscription' : 'onetime-purchase'
    const outcome = await callHarmony<HarmonyPurchaseOutcome>('createIapPurchase', {
      productId,
      buyType,
      developerPayload: orderId,
    })
    if (outcome?.cancelled) {
      await options.onCancel?.()
      return { status: 'pending', orderId }
    }
    await this.confirmPurchase(orderId, buyType, outcome, options)
    return { from: 'native', status: 'success', orderId }
  }

  override async restoreCompletedTransactions(products: PaymentCatalogProduct[] = []) {
    const tickets = await callHarmony<HarmonyPurchaseOutcome[]>('queryIapPurchases')
    let restored = 0
    for (const ticket of tickets ?? []) {
      const productId = ticket.productId?.trim()
      const product = products.find((item) => item.productId === productId)
      const buyType = buyTypeOf(product, ticket.productType)
      const orderId = ticket.developerPayload?.trim() || ''
      try {
        await this.confirmPurchase(orderId, buyType, ticket)
        restored += 1
      } catch {
        continue
      }
    }
    return restored > 0
  }

  private confirmPurchase = async (
    orderId: string,
    buyType: string,
    outcome: HarmonyPurchaseOutcome | undefined,
    options?: PaymentPurchaseOptions,
  ) => {
    const purchaseOrderId = outcome?.purchaseOrderId?.trim() ?? ''
    const purchaseToken = outcome?.purchaseToken?.trim() ?? ''
    const jwsPurchaseOrder = outcome?.jwsPurchaseOrder?.trim() ?? ''
    if (!purchaseOrderId || !purchaseToken || !jwsPurchaseOrder) {
      throw new Error('华为购买票据无效')
    }
    await options?.onChecking?.(orderId)
    const numericOrderId = /^\d+$/.test(orderId) ? orderId : '0'
    const verified = asApiResult(
      await this.deps.apiClient.post(
        '/reader/pay/VerifyReceipt/huaweipay',
        {
          transactionId: purchaseOrderId,
          orderId: numericOrderId,
          bundleId: harmonyBundleId(),
          purchaseType: purchaseTypeOf(buyType, outcome?.productType),
          jwsPurchaseOrder,
          purchaseToken,
        },
        true,
      ),
    )
    if (!verified?.success) {
      throw new Error(verified?.description || verified?.message || '华为支付校验失败')
    }
    await callHarmony('finishIapPurchase', {
      buyType,
      purchaseToken,
      purchaseOrderId,
    }).catch(() => undefined)
    await options?.onApprove?.(orderId)
  }
}
