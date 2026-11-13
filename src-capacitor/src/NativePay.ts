import { App as CapacitorApp } from '@capacitor/app'
import { InAppBrowser } from '@capacitor/inappbrowser'
import { KeepcapeCapacitor } from 'keepcape-plugin'
import 'cordova-plugin-purchase'
import { combineUrlSegments, stringifyParamters } from '@foxycape/core/kernal/common/url'
import { asApiResult, type ApiResult } from '@/account'
import { WebPayment } from '@/payment/WebPayment'
import { readVerifiedOrder } from '@/payment/appleVerifyResult'
import type {
  PaymentCatalogProduct,
  PaymentPlatformName,
  PaymentPurchaseOptions,
  PayResult,
  PreparedOrder,
  StoreDisplayPrice,
  StoreOfferQuote,
} from '@/payment/types'
import { NativeConstants } from './NativeConstants'
import { NativeUrlOpener } from './NativeUrlOpener'

type WechatExecuteData = {
  prepayid?: string
  prepayId?: string
  partnerid?: string
  partnerId?: string
  noncestr?: string
  nonceStr?: string
  timestamp?: string | number
  timeStamp?: string | number
  sign?: string
}

type CdvPricingPhase = {
  price?: string
  priceMicros?: number
  currency?: string
}

type CdvOffer = {
  id?: string
  token?: string
  pricingPhases?: CdvPricingPhase[]
  order: (opts: unknown) => Promise<unknown>
}

type CdvListedProduct = {
  id?: string
  pricing?: CdvPricingPhase
  offers?: CdvOffer[]
  getOffer?: (offerId?: string) => CdvOffer | undefined
}

type CdvStore = {
  isReady: boolean
  products: unknown[]
  verbosity: number
  applicationUsername: string
  register: (products: unknown[]) => void
  initialize: (platforms: unknown[]) => Promise<unknown>
  update?: () => Promise<unknown>
  get: (id: string, platform?: unknown) => CdvListedProduct | undefined
  findInLocalReceipts: (product: unknown) => unknown
  restorePurchases: () => Promise<unknown>
  when: () => CdvStoreWhen
  error: (callback: (error: { isError?: boolean; message?: string }) => void) => void
}

type CdvStoreWhen = {
  updated: (callback: (value: unknown) => void) => CdvStoreWhen
  receiptUpdated: (callback: (value: unknown) => void) => CdvStoreWhen
  productUpdated: (callback: (value: unknown) => void) => CdvStoreWhen
  initiated: (callback: (value: unknown) => void) => CdvStoreWhen
  approved: (callback: (value: CdvTransaction) => void) => CdvStoreWhen
  pending: (callback: (value: unknown) => void) => CdvStoreWhen
  finished: (callback: (value: unknown) => void) => CdvStoreWhen
  verified: (callback: (value: { finish: () => void }) => void) => CdvStoreWhen
  unverified: (callback: (value: unknown) => void) => CdvStoreWhen
  receiptsReady: (callback: (value: unknown) => void) => CdvStoreWhen
  receiptsVerified: (callback: (value: unknown) => void) => CdvStoreWhen
}

type CdvTransaction = {
  transactionId?: string
  originalTransactionId?: string
  purchaseId?: string
  purchaseDate?: Date
  expirationDate?: Date
  products?: { id?: string }[]
  verify?: () => Promise<unknown>
  finish?: () => Promise<unknown>
}

type CdvPurchaseGlobal = {
  Platform: { APPLE_APPSTORE: string; GOOGLE_PLAY: string }
  ProductType: {
    PAID_SUBSCRIPTION: string
    NON_CONSUMABLE: string
    CONSUMABLE: string
  }
  store: CdvStore
}

const RECEIPT_VERIFY_ATTEMPTS = 3
const RECEIPT_VERIFY_DELAY_MS = 1000
const ORDER_PURCHASE_GRACE_MS = 15_000
const PURCHASE_BOUND_TO_ANOTHER_ACCOUNT = 430

const readCdvPurchase = (): CdvPurchaseGlobal => {
  const cdv = (globalThis as { CdvPurchase?: CdvPurchaseGlobal }).CdvPurchase
  if (!cdv?.store) {
    throw new Error('CdvPurchase is unavailable')
  }
  return cdv
}

export class NativePay extends WebPayment {
  private readonly urlOpener = new NativeUrlOpener()
  private purchaseOptions?: PaymentPurchaseOptions
  private catalogProducts: PaymentCatalogProduct[] = []
  private isRestoringPurchases = false
  private restoredReceiptCount = 0
  private receiptAttempt = 0
  private orderStartedAt = 0
  private linkingProductId: string | undefined
  private linkOutcome: 'none' | 'active' | 'bound' | 'failed' = 'none'
  private pendingReceipts = 0
  private receiptIdle: (() => void) | undefined
  private offerRedeemListener: { remove: () => Promise<void> } | undefined
  private isFinishingOfferRedeem = false
  private readonly registeredProductIds = new Set<string>()
  private storeEventsBound = false
  private quotedCheckout: { key: string; prepared: PreparedOrder } | undefined

  override async listStorePrices(
    products: PaymentCatalogProduct[] = [],
    platformName: PaymentPlatformName = 'applepay',
  ): Promise<StoreDisplayPrice[]> {
    const platform = this.cdvPlatform(platformName)
    await this.ensureStore(platform, products)
    const { store } = readCdvPurchase()
    const prices: StoreDisplayPrice[] = []
    for (const item of products) {
      const productId = item.productId?.trim()
      if (!productId) {
        continue
      }
      const price = this.readDisplayPrice(productId, store.get(productId, platform))
      if (price) {
        prices.push(price)
      }
    }
    return prices
  }

  override async quoteStoreOfferPrice(quote: StoreOfferQuote): Promise<StoreDisplayPrice | null> {
    if (quote.platform !== 'googlepay') {
      return null
    }
    const code = quote.promotionCode.trim()
    const productId = quote.productId.trim()
    if (!code || !productId) {
      return null
    }
    const prepared = await this.prepareCheckout('googlepay', quote.goodsId, quote.skuId, code)
    const { Platform } = readCdvPurchase()
    const products = [...(quote.products ?? [])]
    const googleProductId = prepared.googleProductId?.trim()
    if (googleProductId && !products.some((item) => item.productId === googleProductId)) {
      products.push({
        productId: googleProductId,
        buyType: 'subscription',
        useType: 'consumable',
      })
    }
    await this.ensureStore(Platform.GOOGLE_PLAY, products)
    const price = this.readOfferDisplayPrice(Platform.GOOGLE_PLAY, productId, prepared)
    if (!price) {
      return null
    }
    this.quotedCheckout = {
      key: this.quoteKey('googlepay', quote.goodsId, quote.skuId, code),
      prepared,
    }
    return price
  }

  override async restoreCompletedTransactions(products: PaymentCatalogProduct[] = []) {
    const { store, Platform } = readCdvPurchase()
    this.isRestoringPurchases = true
    this.restoredReceiptCount = 0
    try {
      await this.ensureStore(Platform.APPLE_APPSTORE, products)
      const restoreError = await store.restorePurchases()
      await Promise.resolve()
      await this.waitForPendingReceipts()
      if (restoreError) {
        throw this.toRestoreError(restoreError)
      }
      return this.restoredReceiptCount > 0
    } finally {
      this.isRestoringPurchases = false
    }
  }

  private toRestoreError = (value: unknown) => {
    if (value instanceof Error) {
      return value
    }
    if (typeof value === 'object' && value && 'message' in value) {
      const message = (value as { message?: unknown }).message
      if (typeof message === 'string' && message.trim()) {
        return new Error(message)
      }
    }
    return new Error('Could not restore purchases')
  }

  override async purchase(
    platform: string,
    goodsId: string,
    skuId: string,
    options?: PaymentPurchaseOptions,
  ): Promise<PayResult> {
    if (!platform) {
      throw new Error('missing paymentPlatformName.')
    }
    this.cancel()
    this.clearOfferRedeemListener()
    this.cancelCheck = false
    this.receiptAttempt += 1
    const paymentPlatform = platform as PaymentPlatformName
    if (paymentPlatform === 'alipay') {
      const orderId = await this.prepareOrder(paymentPlatform, goodsId, skuId, options?.promotionCode)
      await this.loadAliPay(orderId, options)
      return { from: 'native', status: 'pending', orderId }
    }
    if (paymentPlatform === 'wechatpay') {
      const orderId = await this.prepareOrder(paymentPlatform, goodsId, skuId, options?.promotionCode)
      await this.loadWechatPay(orderId, options)
      return { from: 'native', status: 'pending', orderId }
    }
    if (paymentPlatform === 'paypal') {
      const orderId = await this.prepareOrder(paymentPlatform, goodsId, skuId, options?.promotionCode)
      await this.loadPaypal(orderId, options)
      return { from: 'native', status: 'pending', orderId }
    }
    if (paymentPlatform === 'applepay') {
      const storeOptions = await this.withStoreOffer(paymentPlatform, goodsId, skuId, options)
      await this.loadApplePay(storeOptions)
      return { from: 'native', status: 'pending' }
    }
    if (paymentPlatform === 'googlepay') {
      const storeOptions = await this.withStoreOffer(paymentPlatform, goodsId, skuId, options)
      await this.loadGooglePay(storeOptions)
      return { from: 'native', status: 'pending' }
    }
    return super.purchase(paymentPlatform, goodsId, skuId, options)
  }

  private loadAliPay = async (orderId: string, options?: PaymentPurchaseOptions) => {
    const payUrl = await this.buildExecuteUrl(orderId)
    const result = asApiResult<string>(await this.deps.apiClient.httpClient.get(payUrl))
    if (!result?.success || result.data == null || result.data === '') {
      throw new Error(result?.description || result?.message || '支付宝支付失败')
    }
    const payResult = await KeepcapeCapacitor.aliPay({ orderInfo: String(result.data) })
    await this.checkOrder(orderId, options)
    if (payResult?.payResult === -1) {
      this.cancel()
      await options?.onError?.('支付宝支付失败')
    }
  }

  private loadWechatPay = async (orderId: string, options?: PaymentPurchaseOptions) => {
    const result = asApiResult<WechatExecuteData>(
      await this.deps.apiClient.post('/reader/pay/execute', { orderId }, true),
    )
    const data = result?.data
    const prepayId = data?.prepayid ?? data?.prepayId
    if (!result?.success || !prepayId) {
      throw new Error(result?.description || result?.message || '获取微信预支付订单失败')
    }
    const appId = this.deps.appConfig.oauth?.weixin?.appId ?? ''
    await KeepcapeCapacitor.weChatPay({
      appId,
      payRequestJson: JSON.stringify({
        appId,
        partnerId: data?.partnerid ?? data?.partnerId ?? '',
        prepayId,
        packageValue: 'Sign=WXPay',
        nonceStr: String(data?.noncestr ?? data?.nonceStr ?? ''),
        timeStamp: String(data?.timestamp ?? data?.timeStamp ?? ''),
        sign: data?.sign ?? '',
      }),
    })
    await this.checkOrder(orderId, options)
  }

  private loadPaypal = async (orderId: string, options?: PaymentPurchaseOptions) => {
    const result = asApiResult<string>(
      await this.deps.apiClient.post('/reader/pay/execute', { orderId }, true),
    )
    if (!result?.success || result.data == null || result.data === '') {
      throw new Error(result?.description || result?.message || 'Failed to create PayPal order')
    }
    const paypalOrderId = String(result.data)
    const redirectUri = combineUrlSegments(
      this.deps.apiClient.apiSettings.endPoint,
      '/reader/passport/paypalcallback',
    )
    const environment = this.deps.appConfig.payment?.paypal?.environment?.trim()
    if (!environment) {
      throw new Error('missing paypal environment')
    }
    await InAppBrowser.removeAllListeners()
    await InAppBrowser.addListener('browserClosed', async () => {
      await this.checkOrder(orderId, options)
    })
    await InAppBrowser.addListener('browserPageNavigationCompleted', async (data) => {
      if (data.url?.startsWith(redirectUri)) {
        await InAppBrowser.close()
      }
    })
    const url = `${combineUrlSegments(environment, '/checkoutnow')}?${stringifyParamters({
      token: paypalOrderId,
      redirect_uri: redirectUri,
      native_xo: 1,
      fundingSource: 'paypal',
      integration_artifact: 'MOBILE_SDK',
    })}`
    await this.urlOpener.openUrl(url)
  }

  private withStoreOffer = async (
    platform: PaymentPlatformName,
    goodsId: string,
    skuId: string,
    options?: PaymentPurchaseOptions,
  ) => {
    const code = options?.promotionCode?.trim()
    if (!code) {
      return options
    }
    const quoted = this.quotedCheckout
    const prepared: PreparedOrder =
      quoted?.key === this.quoteKey(platform, goodsId, skuId, code)
        ? quoted.prepared
        : await this.prepareCheckout(platform, goodsId, skuId, code)
    return {
      ...options,
      appleCustomCode: prepared.appleCustomCode,
      appleOfferId: prepared.appleOfferId,
      googleOfferId: prepared.googleOfferId,
      googleProductId: prepared.googleProductId,
      googleBasePlanId: prepared.googleBasePlanId,
    }
  }

  private loadApplePay = async (options?: PaymentPurchaseOptions) => {
    await this.executeCdvPay(options, readCdvPurchase().Platform.APPLE_APPSTORE)
  }

  private loadGooglePay = async (options?: PaymentPurchaseOptions) => {
    await this.executeCdvPay(options, readCdvPurchase().Platform.GOOGLE_PLAY)
  }

  private ensureStore = async (platform: string, products: PaymentCatalogProduct[]) => {
    if (products.length > 0) {
      this.catalogProducts = products
    }
    const { store, ProductType } = readCdvPurchase()
    store.verbosity = 4
    const pending = products.filter((item) => {
      const productId = item.productId?.trim()
      return Boolean(productId) && !this.registeredProductIds.has(`${platform}:${productId}`)
    })
    if (pending.length > 0) {
      store.register(
        pending.map((item) => ({
          type:
            item.buyType === 'subscription'
              ? ProductType.PAID_SUBSCRIPTION
              : item.useType === 'non-consumable'
                ? ProductType.NON_CONSUMABLE
                : ProductType.CONSUMABLE,
          id: item.productId,
          platform,
        })),
      )
      for (const item of pending) {
        this.registeredProductIds.add(`${platform}:${item.productId}`)
      }
    }
    if (!this.storeEventsBound) {
      this.bindStoreEvents(store, platform)
      this.storeEventsBound = true
    }
    if (!store.isReady) {
      await store.initialize([platform])
      return
    }
    if (pending.length > 0) {
      await store.update?.()
    }
  }

  private bindStoreEvents = (store: CdvStore, platform: string) => {
    store
      .when()
      .updated(() => undefined)
      .receiptUpdated(() => undefined)
      .productUpdated(() => undefined)
      .initiated(() => undefined)
      .approved((transaction) => {
        void this.updateTransaction(platform, transaction)
      })
      .pending(() => undefined)
      .finished(() => undefined)
      .verified((receipt) => {
        receipt.finish()
      })
      .unverified(() => undefined)
      .receiptsReady(() => undefined)
      .receiptsVerified(() => undefined)
    store.error((error) => {
      if (this.isRestoringPurchases || !error.isError) {
        return
      }
      void this.purchaseOptions?.onError?.(error.message)
    })
  }

  private cdvPlatform = (platformName: PaymentPlatformName) => {
    const { Platform } = readCdvPurchase()
    return platformName === 'googlepay' ? Platform.GOOGLE_PLAY : Platform.APPLE_APPSTORE
  }

  private quoteKey = (platform: string, goodsId: string, skuId: string, code: string) =>
    `${platform}:${goodsId}:${skuId}:${code}`

  private readPhasePrice = (productId: string, phase?: CdvPricingPhase): StoreDisplayPrice | null => {
    const formattedPrice = phase?.price?.trim()
    if (!formattedPrice) {
      return null
    }
    const micros = phase?.priceMicros
    const currencyCode = phase?.currency?.trim()
    return {
      productId,
      formattedPrice,
      ...(typeof micros === 'number' && Number.isFinite(micros) ? { amount: micros / 1_000_000 } : {}),
      ...(currencyCode ? { currencyCode } : {}),
    }
  }

  private readDisplayPrice = (productId: string, product: CdvListedProduct | undefined) => {
    const direct = this.readPhasePrice(productId, product?.pricing)
    if (direct) {
      return direct
    }
    return this.readPhasePrice(productId, product?.offers?.[0]?.pricingPhases?.[0])
  }

  private readOfferDisplayPrice = (
    platform: string,
    productId: string,
    prepared: PreparedOrder,
  ): StoreDisplayPrice | null => {
    const { store, Platform } = readCdvPurchase()
    const storeProductId =
      platform === Platform.GOOGLE_PLAY && prepared.googleProductId?.trim()
        ? prepared.googleProductId.trim()
        : productId
    const product = store.get(storeProductId, platform)
    const googleOfferId = prepared.googleOfferId?.trim()
    if (platform === Platform.GOOGLE_PLAY && googleOfferId) {
      const offerKey = [storeProductId, prepared.googleBasePlanId?.trim(), googleOfferId]
        .filter((part) => part)
        .join('@')
      const matched =
        product?.offers?.find((item) => item.id === offerKey || item.token === googleOfferId) ??
        product?.getOffer?.(offerKey)
      return this.readPhasePrice(productId, matched?.pricingPhases?.[0])
    }
    const offerId = platform === Platform.APPLE_APPSTORE ? prepared.appleOfferId?.trim() : undefined
    if (!offerId) {
      return null
    }
    const matched =
      product?.offers?.find((item) => item.id === offerId || item.token === offerId) ??
      product?.getOffer?.(offerId)
    return this.readPhasePrice(productId, matched?.pricingPhases?.[0])
  }

  private executeCdvPay = async (options: PaymentPurchaseOptions | undefined, platform: string) => {
    this.purchaseOptions = options
    this.orderStartedAt = Date.now()
    await this.ensureStore(platform, options?.products ?? [])
    const { store } = readCdvPurchase()
    const productId = options?.productId
    if (!productId) {
      throw new Error('missing productId')
    }
    const user = await this.deps.account.getUser()
    const accountId = user?.accountId?.toString() ?? ''
    store.applicationUsername = accountId
    if (options?.buyType === 'subscription') {
      const settled = await this.linkActiveSubscription(productId)
      if (settled) {
        return
      }
    }
    const { Platform } = readCdvPurchase()
    const appleCode = options?.appleCustomCode?.trim()
    if (platform === Platform.APPLE_APPSTORE && appleCode) {
      await this.beginAppleOfferRedeem(appleCode)
      return
    }
    const googleOfferId = options?.googleOfferId?.trim()
    const storeProductId =
      platform === Platform.GOOGLE_PLAY && options?.googleProductId?.trim()
        ? options.googleProductId.trim()
        : productId
    const myProduct = store.get(storeProductId, platform)
    if (platform === Platform.GOOGLE_PLAY && googleOfferId) {
      const offerKey = [storeProductId, options?.googleBasePlanId?.trim(), googleOfferId]
        .filter((part) => part)
        .join('@')
      const matched =
        myProduct?.offers?.find((item) => item.id === offerKey || item.token === googleOfferId) ??
        myProduct?.getOffer?.(offerKey)
      if (!matched?.token || !this.readPhasePrice(productId, matched.pricingPhases?.[0])) {
        await options?.onError?.('missing store offer')
        return
      }
      const orderResult = await matched.order({
        applicationUsername: accountId,
        googlePlay: { accountId, offerToken: matched.token },
      })
      if (orderResult) {
        await options?.onError?.(this.readStoreMessage(orderResult))
      }
      return
    }
    const offerId = platform === Platform.APPLE_APPSTORE ? options?.appleOfferId : undefined
    const matched = offerId
      ? myProduct?.offers?.find((item) => item.id === offerId || item.token === offerId)
      : undefined
    const offer = matched ?? (offerId ? myProduct?.getOffer?.(offerId) : undefined) ?? myProduct?.getOffer?.()
    const googlePlay: { accountId: string; offerToken?: string } = { accountId }
    if (matched?.token) {
      googlePlay.offerToken = matched.token
    }
    if (!offer) {
      await options?.onError?.('missing store offer')
      return
    }
    const orderResult = await offer.order({
      applicationUsername: accountId,
      googlePlay,
    })
    if (orderResult) {
      await options?.onError?.(this.readStoreMessage(orderResult))
    }
  }

  private beginAppleOfferRedeem = async (code: string) => {
    const appId = this.deps.appConfig.payment?.apple?.appId?.trim()
    if (!appId) {
      throw new Error('missing apple appId')
    }
    const attempt = this.receiptAttempt
    this.clearOfferRedeemListener()
    this.offerRedeemListener = await CapacitorApp.addListener('resume', () => {
      void this.finishAppleOfferRedeem(attempt)
    })
    await InAppBrowser.openInExternalBrowser({
      url: `https://apps.apple.com/redeem?${stringifyParamters({
        ctx: 'offercodes',
        id: appId,
        code,
      })}`,
    })
  }

  private finishAppleOfferRedeem = async (attempt: number) => {
    if (this.isFinishingOfferRedeem || attempt !== this.receiptAttempt || this.cancelCheck) {
      return
    }
    this.isFinishingOfferRedeem = true
    try {
      const { store } = readCdvPurchase()
      await store.restorePurchases()
      await Promise.resolve()
      await this.waitForPendingReceipts()
    } finally {
      this.isFinishingOfferRedeem = false
    }
  }

  private clearOfferRedeemListener = () => {
    const listener = this.offerRedeemListener
    this.offerRedeemListener = undefined
    void listener?.remove()
  }

  private readStoreMessage = (value: unknown) => {
    if (typeof value === 'object' && value && 'message' in value) {
      const message = (value as { message?: unknown }).message
      if (typeof message === 'string' && message.trim()) {
        return message
      }
    }
    return 'Payment failed'
  }

  private linkActiveSubscription = async (productId: string) => {
    this.linkingProductId = productId
    this.linkOutcome = 'none'
    try {
      const { store } = readCdvPurchase()
      await store.restorePurchases()
      await Promise.resolve()
      await this.waitForPendingReceipts()
      return this.linkOutcome !== 'none'
    } finally {
      this.linkingProductId = undefined
    }
  }

  private updateTransaction = async (
    platform: string,
    transaction: CdvTransaction | undefined,
  ) => {
    const release = this.holdReceipt()
    try {
      const attempt = this.receiptAttempt
      const options = this.purchaseOptions
      const productId = transaction?.products?.find((item) => item.id)?.id
      if (this.shouldSkipLinkedTransaction(transaction, productId)) {
        return
      }
      const { Platform } = readCdvPurchase()
      let transactionId = transaction?.transactionId
      let platformName: PaymentPlatformName = 'googlepay'
      let bundleId = NativeConstants.packageName
      if (platform === Platform.APPLE_APPSTORE) {
        platformName = 'applepay'
        transactionId = transaction?.transactionId ?? transaction?.originalTransactionId
        if (transactionId === 'appstore.application') {
          return
        }
      } else if (platform === Platform.GOOGLE_PLAY) {
        platformName = 'googlepay'
        bundleId = NativeConstants.androidPackageName
        transactionId = transaction?.purchaseId ?? transaction?.transactionId
      }
      const purchaseType = this.resolvePurchaseType(productId)
      const result = await this.verifyStoreReceipt(
        platformName,
        transactionId,
        bundleId,
        purchaseType,
        attempt,
      )
      if (!this.isRestoringPurchases && (attempt !== this.receiptAttempt || this.cancelCheck)) {
        return
      }
      const ownsCurrentPurchase = this.ownsCurrentPurchase(transaction)
      if (result?.success) {
        await transaction?.verify?.()
        if (this.isRestoringPurchases) {
          this.restoredReceiptCount += 1
        }
        if (this.linkingProductId && productId === this.linkingProductId) {
          this.linkOutcome = 'active'
        }
        if (!this.isRestoringPurchases && ownsCurrentPurchase) {
          this.clearOfferRedeemListener()
          await options?.onApprove?.(readVerifiedOrder(result.data).orderId)
        }
        return
      }
      if (this.linkingProductId && productId === this.linkingProductId) {
        this.linkOutcome =
          result?.code === PURCHASE_BOUND_TO_ANOTHER_ACCOUNT ? 'bound' : 'failed'
      }
      if (!this.isRestoringPurchases && ownsCurrentPurchase) {
        await options?.onError?.(result?.description || result?.message || 'Payment failed')
      }
    } finally {
      release()
    }
  }

  private shouldSkipLinkedTransaction = (
    transaction: CdvTransaction | undefined,
    productId: string | undefined,
  ) => {
    if (!this.linkingProductId) {
      return false
    }
    if (productId !== this.linkingProductId) {
      return true
    }
    return !this.isUnexpired(transaction)
  }

  private ownsCurrentPurchase = (transaction: CdvTransaction | undefined) => {
    const productId = transaction?.products?.find((item) => item.id)?.id
    if (this.linkingProductId) {
      return productId === this.linkingProductId && this.isUnexpired(transaction)
    }
    return this.isCurrentOrderTransaction(transaction)
  }

  private isUnexpired = (transaction: CdvTransaction | undefined) => {
    const expiresAt = transaction?.expirationDate?.getTime()
    return expiresAt != null && !Number.isNaN(expiresAt) && expiresAt > Date.now()
  }

  private holdReceipt = () => {
    this.pendingReceipts += 1
    let released = false
    return () => {
      if (released) {
        return
      }
      released = true
      this.pendingReceipts -= 1
      if (this.pendingReceipts === 0) {
        const resolve = this.receiptIdle
        this.receiptIdle = undefined
        resolve?.()
      }
    }
  }

  private waitForPendingReceipts = () => {
    if (this.pendingReceipts === 0) {
      return Promise.resolve()
    }
    return new Promise<void>((resolve) => {
      this.receiptIdle = resolve
    })
  }

  private isCurrentOrderTransaction = (transaction: CdvTransaction | undefined) => {
    const productId = transaction?.products?.find((item) => item.id)?.id
    if (!productId || productId !== this.purchaseOptions?.productId) {
      return false
    }
    const purchasedAt = transaction?.purchaseDate?.getTime()
    if (purchasedAt == null || Number.isNaN(purchasedAt)) {
      return true
    }
    return purchasedAt >= this.orderStartedAt - ORDER_PURCHASE_GRACE_MS
  }

  private verifyStoreReceipt = async (
    platformName: PaymentPlatformName,
    transactionId: string | undefined,
    bundleId: string,
    purchaseType: number,
    receiptAttempt: number,
  ) => {
    const attempts = RECEIPT_VERIFY_ATTEMPTS
    let last: ApiResult<string> | undefined
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (!this.isRestoringPurchases && (receiptAttempt !== this.receiptAttempt || this.cancelCheck)) {
        return last
      }
      last = asApiResult<string>(
        await this.deps.apiClient.post(
          `/reader/pay/VerifyReceipt/${platformName}`,
          { transactionid: transactionId, bundleId, purchaseType },
          true,
        ),
      )
      if (last?.success || attempt >= attempts - 1) {
        return last
      }
      await this.waitBeforeReceiptRetry(RECEIPT_VERIFY_DELAY_MS * (attempt + 1))
    }
    return last
  }

  private waitBeforeReceiptRetry = (delayMs: number) =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, delayMs)
    })

  private resolvePurchaseType = (productId?: string) => {
    const options = this.purchaseOptions
    const resolvedId = productId || options?.productId
    const buyType =
      options?.productId === resolvedId
        ? options.buyType
        : (options?.products?.find((item) => item.productId === resolvedId)?.buyType ??
          this.catalogProducts.find((item) => item.productId === resolvedId)?.buyType)
    return buyType === 'onetime-purchase' ? 1 : 2
  }
}
