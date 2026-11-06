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
  StoreOfferQuote,
} from '@/payment/types'
import { ApiBridgeKeys } from './ApiBridgeKeys'

const APPLE_BUNDLE_ID = 'com.keepcape.reader'
const APPLE_PAYMENT_CANCELLED = 2
const ORDER_PURCHASE_GRACE_MS = 15_000
const RESTORE_WAIT_MS = 20_000

type AppleIapTransaction = {
  transactionIdentifier?: string
  originalTransactionIdentifier?: string
  transactionDate?: string
  errorCode?: number
  errorMessage?: string
  payment?: {
    productIdentifier?: string
  }
}

type VerifyReceiptPayload = {
  productId?: string
  transaction?: AppleIapTransaction
}

type PurchaseFailedPayload = {
  productId?: string
  errorCode?: number
  errorMessage?: string
}

export class ElectronPay extends WebPayment {
  private receiptListenerBound = false
  private purchaseOptions?: PaymentPurchaseOptions
  private receiptAttempt = 0
  private orderStartedAt = 0
  private approvedReceiptAttempt = -1
  private isFinishingOfferRedeem = false
  private offerRedeemArmed = false
  private restoredOfferAttempt = -1
  private offerRedeemCleanup?: () => void
  private isAwaitingRestore = false
  private restorePending = 0
  private restoreVerified = 0
  private restoreIdle?: () => void

  override cancel() {
    super.cancel()
    if (!this.offerRedeemArmed) {
      this.clearOfferRedeemListener()
    }
  }

  override async listStorePrices(products: PaymentCatalogProduct[] = []): Promise<StoreDisplayPrice[]> {
    const ids = products.map((item) => item.productId?.trim()).filter((id): id is string => Boolean(id))
    if (!ids.length) {
      return []
    }
    try {
      const listed = (await window.localApi.invoke(ApiBridgeKeys.GetStoreProductsKey, ids)) as StoreDisplayPrice[]
      if (!Array.isArray(listed)) {
        return []
      }
      return listed.filter((item) => item?.productId && item.formattedPrice?.trim())
    } catch {
      return []
    }
  }

  override async quoteStoreOfferPrice(_quote: StoreOfferQuote): Promise<StoreDisplayPrice | null> {
    return null
  }

  override async restoreCompletedTransactions(_products?: PaymentCatalogProduct[]) {
    this.bindReceiptListener()
    this.isAwaitingRestore = true
    this.restorePending = 0
    this.restoreVerified = 0
    try {
      await window.localApi.invoke(ApiBridgeKeys.RestoreCompletedTransactionsKey)
      return await this.waitForRestore()
    } catch {
      return false
    } finally {
      this.isAwaitingRestore = false
      this.restoreIdle = undefined
    }
  }

  override async purchase(
    platform: string,
    goodsId: string,
    skuId: string,
    options?: PaymentPurchaseOptions,
  ): Promise<PayResult> {
    if (platform !== 'applepay') {
      return super.purchase(platform, goodsId, skuId, options)
    }
    if (!options?.productId) {
      throw new Error('missing productId')
    }
    this.offerRedeemArmed = false
    this.clearOfferRedeemListener()
    this.cancel()
    this.cancelCheck = false
    this.receiptAttempt += 1
    this.restoredOfferAttempt = -1
    this.bindReceiptListener()
    const code = options.promotionCode?.trim()
    const purchaseOptions = code
      ? await this.withAppleOffer(goodsId, skuId, options, code)
      : options
    const appleCode = purchaseOptions.appleCustomCode?.trim()
    if (appleCode) {
      this.purchaseOptions = purchaseOptions
      this.orderStartedAt = Date.now()
      try {
        await this.beginAppleOfferRedeem(appleCode)
      } catch (error) {
        this.purchaseOptions = undefined
        throw error
      }
      return { from: 'native', status: 'pending' }
    }
    const canPay = await window.localApi.invoke(ApiBridgeKeys.CanMakePaymentsKey)
    if (!canPay) {
      throw new Error('Apple Pay is unavailable')
    }
    const user = await this.deps.account.getUser()
    this.purchaseOptions = purchaseOptions
    this.orderStartedAt = Date.now()
    try {
      const started = await window.localApi.invoke(
        ApiBridgeKeys.PurchaseProductKey,
        purchaseOptions.productId,
        {
          quantity: 1,
          userId: user?.accountId?.toString() ?? '',
        },
      )
      if (!started) {
        throw new Error('Failed to start Apple Pay')
      }
    } catch (error) {
      this.purchaseOptions = undefined
      throw error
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

  private beginAppleOfferRedeem = async (code: string) => {
    const appId = this.deps.appConfig.payment?.apple?.appId?.trim()
    if (!appId) {
      throw new Error('missing apple appId')
    }
    const attempt = this.receiptAttempt
    this.clearOfferRedeemListener()
    this.offerRedeemArmed = false
    const arm = () => {
      this.offerRedeemArmed = true
    }
    const tryFinish = () => {
      if (!this.offerRedeemArmed) {
        return
      }
      void this.finishAppleOfferRedeem(attempt)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        arm()
        return
      }
      tryFinish()
    }
    window.addEventListener('blur', arm)
    window.addEventListener('focus', tryFinish)
    document.addEventListener('visibilitychange', onVisibility)
    this.offerRedeemCleanup = () => {
      window.removeEventListener('blur', arm)
      window.removeEventListener('focus', tryFinish)
      document.removeEventListener('visibilitychange', onVisibility)
    }
    try {
      await window.localApi.invoke(
        ApiBridgeKeys.OpenExternalKey,
        `https://apps.apple.com/redeem?${stringifyParamters({
          ctx: 'offercodes',
          id: appId,
          code,
        })}`,
      )
    } catch (error) {
      this.offerRedeemArmed = false
      this.clearOfferRedeemListener()
      throw error
    }
  }

  private finishAppleOfferRedeem = async (attempt: number) => {
    if (this.isFinishingOfferRedeem || attempt !== this.receiptAttempt || this.restoredOfferAttempt === attempt) {
      return
    }
    this.offerRedeemArmed = false
    this.restoredOfferAttempt = attempt
    this.clearOfferRedeemListener()
    this.cancelCheck = false
    this.isFinishingOfferRedeem = true
    try {
      await this.restoreCompletedTransactions()
    } finally {
      this.isFinishingOfferRedeem = false
    }
  }

  private clearOfferRedeemListener = () => {
    const cleanup = this.offerRedeemCleanup
    this.offerRedeemCleanup = undefined
    cleanup?.()
  }

  private bindReceiptListener = () => {
    if (this.receiptListenerBound) {
      return
    }
    this.receiptListenerBound = true
    window.localApi.on(ApiBridgeKeys.VerifyReceiptKey, (_event: unknown, payload: VerifyReceiptPayload) => {
      void this.verifyReceipt(payload)
    })
    window.localApi.on(ApiBridgeKeys.PurchaseFailedKey, (_event: unknown, payload: PurchaseFailedPayload) => {
      void this.handlePurchaseFailed(payload)
    })
  }

  private waitForRestore = () =>
    new Promise<boolean>((resolve) => {
      let settled = false
      const finish = (value: boolean) => {
        if (settled) {
          return
        }
        settled = true
        window.clearTimeout(timer)
        this.restoreIdle = undefined
        resolve(value)
      }
      const timer = window.setTimeout(() => finish(this.restoreVerified > 0), RESTORE_WAIT_MS)
      const check = () => {
        if (this.restorePending === 0 && this.restoreVerified > 0) {
          finish(true)
        }
      }
      this.restoreIdle = check
      check()
    })

  private holdRestoreReceipt = () => {
    if (!this.isAwaitingRestore) {
      return undefined
    }
    this.restorePending += 1
    let released = false
    return (verified: boolean) => {
      if (released) {
        return
      }
      released = true
      this.restorePending -= 1
      if (verified) {
        this.restoreVerified += 1
      }
      if (this.restorePending === 0) {
        this.restoreIdle?.()
      }
    }
  }

  private verifyReceipt = async (payload: VerifyReceiptPayload) => {
    const release = this.holdRestoreReceipt()
    const attempt = this.receiptAttempt
    const preparedOrderId = readApplePreparedOrderId()
    try {
      const transaction = payload?.transaction
      const productId = payload?.productId || transaction?.payment?.productIdentifier
      const transactionId =
        transaction?.originalTransactionIdentifier || transaction?.transactionIdentifier
      const body: Record<string, unknown> = {
        transactionid: transactionId,
        bundleId: APPLE_BUNDLE_ID,
        purchaseType: this.resolvePurchaseType(productId),
      }
      if (preparedOrderId) {
        body.orderId = preparedOrderId
      }
      const result = asApiResult(
        await this.deps.apiClient.post('/reader/pay/VerifyReceipt/applepay', body, true),
      )
      const verified = readVerifiedOrder(result?.data)
      const ownsCurrentOrder =
        attempt === this.receiptAttempt &&
        !this.cancelCheck &&
        this.isCurrentOrderTransaction(productId, transaction?.transactionDate)
      if (result?.success) {
        if (verified.preparedOrderConsumed && preparedOrderId) {
          clearApplePreparedOrderId(preparedOrderId)
        }
        window.localApi.send(ApiBridgeKeys.VerifyReceiptResultKey, {
          success: true,
          data: { transaction },
        })
        if (ownsCurrentOrder && this.approvedReceiptAttempt !== attempt) {
          this.approvedReceiptAttempt = attempt
          this.clearOfferRedeemListener()
          await this.purchaseOptions?.onApprove?.(verified.orderId)
        }
        release?.(true)
        return
      }
      window.localApi.send(ApiBridgeKeys.VerifyReceiptResultKey, {
        success: false,
        data: { transaction },
      })
      if (ownsCurrentOrder) {
        await this.purchaseOptions?.onError?.(result?.description || result?.message || 'Payment failed')
      }
      release?.(false)
    } catch (error) {
      release?.(false)
      throw error
    }
  }

  private handlePurchaseFailed = async (payload: PurchaseFailedPayload) => {
    if (!this.isCurrentPurchase(payload?.productId)) {
      return
    }
    if (payload?.errorCode === APPLE_PAYMENT_CANCELLED) {
      await this.purchaseOptions?.onCancel?.()
      return
    }
    await this.purchaseOptions?.onError?.(payload?.errorMessage || 'Payment failed')
  }

  private resolvePurchaseType = (productId?: string) => {
    const options = this.purchaseOptions
    const buyType =
      options?.productId === productId
        ? options.buyType
        : options?.products?.find((item) => item.productId === productId)?.buyType
    return buyType === 'onetime-purchase' ? 1 : 2
  }

  private isCurrentPurchase = (productId?: string) => {
    const currentProductId = this.purchaseOptions?.productId
    return !currentProductId || currentProductId === productId
  }

  private isCurrentOrderTransaction = (productId?: string, transactionDate?: string) => {
    if (!this.isCurrentPurchase(productId)) {
      return false
    }
    if (!transactionDate?.trim()) {
      return true
    }
    const purchasedAt = Date.parse(transactionDate)
    if (Number.isNaN(purchasedAt)) {
      return true
    }
    return purchasedAt >= this.orderStartedAt - ORDER_PURCHASE_GRACE_MS
  }
}
