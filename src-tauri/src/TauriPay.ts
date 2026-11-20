import { stringifyParamters } from '@foxycape/core/kernal/common/url'
import { asApiResult } from '@/account'
import { WebPayment } from '@/payment/WebPayment'
import {
  clearApplePreparedOrderId,
  readApplePreparedOrderId,
  writeApplePreparedOrderId,
} from '@/payment/applePreparedOrder'
import { readVerifiedOrder } from '@/payment/appleVerifyResult'
import type {
  PaymentCatalogProduct,
  PaymentPurchaseOptions,
  PayResult,
  StoreDisplayPrice,
} from '@/payment/types'
import { openUrl } from '@tauri-apps/plugin-opener'
import { closeOwnedPopup } from './closeAppPopups'

const APPLE_BUNDLE_ID = 'com.keepcape.reader'
const UNSETTLED_KEY = 'keepcape.appleUnsettledReceipts'
const ORDER_PURCHASE_GRACE_MS = 15_000

type StoreProductType = 'subs' | 'inapp'

type StorePurchase = {
  productId: string
  purchaseTime: number
  purchaseToken: string
  originalId?: string
}

type UnsettledReceipt = {
  transactionId: string
  productId: string
  purchaseType: number
}

const isMacAppStore = () => import.meta.env.VITE_DISTRIBUTION === 'mas'

const productTypeFor = (buyType?: string): StoreProductType =>
  buyType === 'onetime-purchase' ? 'inapp' : 'subs'

const readUnsettled = (): UnsettledReceipt[] => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(UNSETTLED_KEY) ?? '[]') as unknown
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed.filter(
      (item): item is UnsettledReceipt =>
        !!item &&
        typeof item === 'object' &&
        typeof (item as UnsettledReceipt).transactionId === 'string' &&
        typeof (item as UnsettledReceipt).productId === 'string' &&
        typeof (item as UnsettledReceipt).purchaseType === 'number',
    )
  } catch {
    return []
  }
}

const writeUnsettled = (items: UnsettledReceipt[]) => {
  try {
    if (!items.length) {
      window.localStorage.removeItem(UNSETTLED_KEY)
      return
    }
    window.localStorage.setItem(UNSETTLED_KEY, JSON.stringify(items))
  } catch {
    // 浏览器禁止写入本地存储时，这次失败的校验只能等下一次购买再提交。
  }
}

export class TauriPay extends WebPayment {
  private purchaseOptions?: PaymentPurchaseOptions
  private orderStartedAt = 0
  private verifiedIds = new Set<string>()
  private verifyingIds = new Set<string>()
  private storeListenerBound = false

  constructor(deps: ConstructorParameters<typeof WebPayment>[0]) {
    super(deps)
    if (isMacAppStore()) {
      void this.bindStoreListener()
      void this.retryUnsettled()
    }
  }

  protected override closePayWindow(payWindow?: Window | null) {
    closeOwnedPopup(payWindow)
  }

  override async listStorePrices(products: PaymentCatalogProduct[] = []): Promise<StoreDisplayPrice[]> {
    if (!isMacAppStore()) {
      return []
    }
    const { getProducts } = await import('@choochmeque/tauri-plugin-iap-api')
    const groups = new Map<StoreProductType, string[]>()
    for (const product of products) {
      const id = product.productId?.trim()
      if (!id) {
        continue
      }
      const type = productTypeFor(product.buyType)
      groups.set(type, [...(groups.get(type) ?? []), id])
    }
    const listed: StoreDisplayPrice[] = []
    for (const [productType, ids] of groups) {
      try {
        const result = await getProducts(ids, productType)
        for (const item of result.products) {
          const formattedPrice = item.formattedPrice?.trim()
          if (!item.productId || !formattedPrice) {
            continue
          }
          listed.push({
            productId: item.productId,
            formattedPrice,
            currencyCode: item.priceCurrencyCode,
            amount: item.priceAmountMicros ? item.priceAmountMicros / 1_000_000 : undefined,
          })
        }
      } catch {
        // 商店标价暂时读不到时，结账页继续用套餐目录上的价格。
      }
    }
    return listed
  }

  override async restoreCompletedTransactions(products?: PaymentCatalogProduct[]) {
    if (!isMacAppStore()) {
      return false
    }
    this.purchaseOptions = {
      ...this.purchaseOptions,
      products,
    }
    await this.retryUnsettled()
    return this.restoreStorePurchases()
  }

  override async purchase(
    platform: string,
    goodsId: string,
    skuId: string,
    options?: PaymentPurchaseOptions,
  ): Promise<PayResult> {
    if (!isMacAppStore() || platform !== 'applepay') {
      return super.purchase(platform, goodsId, skuId, options)
    }
    if (!options?.productId) {
      throw new Error('missing productId')
    }
    this.cancel()
    this.cancelCheck = false
    const code = options.promotionCode?.trim()
    const purchaseOptions = code ? await this.withAppleOffer(goodsId, skuId, options, code) : options
    this.purchaseOptions = purchaseOptions
    this.orderStartedAt = Date.now()
    await this.retryUnsettled()
    const appleCode = purchaseOptions.appleCustomCode?.trim()
    if (appleCode) {
      await this.redeemOffer(appleCode)
      await this.restoreStorePurchases()
      return { from: 'native', status: 'pending' }
    }
    const { purchase } = await import('@choochmeque/tauri-plugin-iap-api')
    try {
      const bought = await purchase(purchaseOptions.productId, productTypeFor(purchaseOptions.buyType))
      await this.verifyPurchase(bought)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (/cancel/i.test(message)) {
        await purchaseOptions.onCancel?.()
        return { from: 'native', status: 'pending' }
      }
      await purchaseOptions.onError?.(message || 'Payment failed')
      return { from: 'native', status: 'pending' }
    }
    return { from: 'native', status: 'pending' }
  }

  private withAppleOffer = async (
    goodsId: string,
    skuId: string,
    options: PaymentPurchaseOptions,
    promotionCode: string,
  ) => {
    const prepared = await this.prepareCheckout('applepay', goodsId, skuId, promotionCode)
    writeApplePreparedOrderId(prepared.orderId)
    return {
      ...options,
      appleCustomCode: prepared.appleCustomCode,
      appleOfferId: prepared.appleOfferId,
    }
  }

  private redeemOffer = async (code: string) => {
    const appId = this.deps.appConfig.payment?.apple?.appId?.trim()
    if (!appId) {
      throw new Error('missing apple appId')
    }
    await openUrl(
      `https://apps.apple.com/redeem?${stringifyParamters({
        ctx: 'offercodes',
        id: appId,
        code,
      })}`,
    )
  }

  private bindStoreListener = async () => {
    if (this.storeListenerBound) {
      return
    }
    this.storeListenerBound = true
    try {
      const { onPurchaseUpdated } = await import('@choochmeque/tauri-plugin-iap-api')
      await onPurchaseUpdated((purchase) => {
        void this.verifyPurchase(purchase)
      })
    } catch (error) {
      this.storeListenerBound = false
      console.error('Failed to listen for App Store purchases', error)
    }
  }

  private restoreStorePurchases = async () => {
    const { restorePurchases } = await import('@choochmeque/tauri-plugin-iap-api')
    let verified = false
    for (const productType of ['subs', 'inapp'] as const) {
      const restored = await restorePurchases(productType)
      for (const purchase of restored.purchases) {
        if (await this.verifyPurchase(purchase)) {
          verified = true
        }
      }
    }
    return verified
  }

  private retryUnsettled = async () => {
    const pending = readUnsettled()
    for (const receipt of pending) {
      await this.submitReceipt(receipt.transactionId, receipt.productId, receipt.purchaseType, undefined)
    }
  }

  private verifyPurchase = async (purchase: StorePurchase) => {
    const transactionId = purchase.originalId?.trim() || purchase.purchaseToken?.trim()
    if (!transactionId || this.verifiedIds.has(transactionId) || this.verifyingIds.has(transactionId)) {
      return this.verifiedIds.has(transactionId)
    }
    this.verifyingIds.add(transactionId)
    const purchaseType = this.resolvePurchaseType(purchase.productId)
    const purchasedAt = Number.isFinite(purchase.purchaseTime)
      ? new Date(purchase.purchaseTime).toISOString()
      : undefined
    try {
      return await this.submitReceipt(transactionId, purchase.productId, purchaseType, purchasedAt)
    } finally {
      this.verifyingIds.delete(transactionId)
    }
  }

  private submitReceipt = async (
    transactionId: string,
    productId: string,
    purchaseType: number,
    transactionDate?: string,
  ) => {
    const preparedOrderId = readApplePreparedOrderId()
    const body: Record<string, unknown> = {
      transactionid: transactionId,
      bundleId: APPLE_BUNDLE_ID,
      purchaseType,
    }
    if (preparedOrderId) {
      body.orderId = preparedOrderId
    }
    try {
      const result = asApiResult(
        await this.deps.apiClient.post('/reader/pay/VerifyReceipt/applepay', body, true),
      )
      if (!result?.success) {
        this.rememberUnsettled({ transactionId, productId, purchaseType })
        if (this.ownsCurrentOrder(productId, transactionDate)) {
          await this.purchaseOptions?.onError?.(result?.description || result?.message || 'Payment failed')
        }
        return false
      }
      this.verifiedIds.add(transactionId)
      this.forgetUnsettled(transactionId)
      const verified = readVerifiedOrder(result.data)
      if (verified.preparedOrderConsumed && preparedOrderId) {
        clearApplePreparedOrderId(preparedOrderId)
      }
      if (this.ownsCurrentOrder(productId, transactionDate)) {
        await this.purchaseOptions?.onApprove?.(verified.orderId)
      }
      return true
    } catch (error) {
      this.rememberUnsettled({ transactionId, productId, purchaseType })
      if (this.ownsCurrentOrder(productId, transactionDate)) {
        await this.purchaseOptions?.onError?.(error)
      }
      return false
    }
  }

  private rememberUnsettled = (receipt: UnsettledReceipt) => {
    const pending = readUnsettled().filter((item) => item.transactionId !== receipt.transactionId)
    pending.push(receipt)
    writeUnsettled(pending)
  }

  private forgetUnsettled = (transactionId: string) => {
    writeUnsettled(readUnsettled().filter((item) => item.transactionId !== transactionId))
  }

  private resolvePurchaseType = (productId?: string) => {
    const options = this.purchaseOptions
    const buyType =
      options?.productId === productId
        ? options.buyType
        : options?.products?.find((item) => item.productId === productId)?.buyType
    return productTypeFor(buyType) === 'inapp' ? 1 : 2
  }

  private ownsCurrentOrder = (productId?: string, transactionDate?: string) => {
    if (this.cancelCheck) {
      return false
    }
    const currentProductId = this.purchaseOptions?.productId
    if (currentProductId && currentProductId !== productId) {
      return false
    }
    if (!transactionDate?.trim() || !this.orderStartedAt) {
      return Boolean(currentProductId)
    }
    const purchasedAt = Date.parse(transactionDate)
    if (Number.isNaN(purchasedAt)) {
      return true
    }
    return purchasedAt >= this.orderStartedAt - ORDER_PURCHASE_GRACE_MS
  }
}
