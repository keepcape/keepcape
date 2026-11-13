import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NativePay } from '../../src-capacitor/src/NativePay'

const {
  aliPay,
  weChatPay,
  googlePay,
  openInWebView,
  openInExternalBrowser,
  addListener,
  removeAllListeners,
  closeBrowser,
  addAppListener,
} = vi.hoisted(() => ({
  aliPay: vi.fn(async () => ({ payResult: 0, result: 'ok' })),
  weChatPay: vi.fn(async () => ({ value: 'ok' })),
  googlePay: vi.fn(async () => ({ value: 'ok' })),
  openInWebView: vi.fn(async () => undefined),
  openInExternalBrowser: vi.fn(async () => undefined),
  addListener: vi.fn(async () => ({ remove: vi.fn() })),
  removeAllListeners: vi.fn(async () => undefined),
  closeBrowser: vi.fn(async () => undefined),
  addAppListener: vi.fn(async () => ({ remove: vi.fn(async () => undefined) })),
}))

vi.mock('keepcape-plugin', () => ({
  KeepcapeCapacitor: {
    aliPay,
    weChatPay,
    googlePay,
  },
}))

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: addAppListener,
  },
}))

vi.mock('@capacitor/inappbrowser', () => ({
  InAppBrowser: {
    openInWebView,
    openInExternalBrowser,
    addListener,
    removeAllListeners,
    close: closeBrowser,
  },
  ToolbarPosition: { TOP: 'TOP' },
  iOSViewStyle: { FULL_SCREEN: 'FULL_SCREEN' },
  iOSAnimation: { FLIP_HORIZONTAL: 'FLIP_HORIZONTAL' },
}))

vi.mock('cordova-plugin-purchase', () => ({}))

const post = vi.fn()
const sign = vi.fn(async (parameters: Record<string, unknown>) => ({
  ...parameters,
  X_Public_Token: 'sig',
}))
const httpGet = vi.fn()

const createPay = () =>
  new NativePay({
    apiClient: {
      post,
      sign,
      get: vi.fn(),
      httpClient: { get: httpGet },
      apiSettings: { endPoint: 'https://gw-test.keepcape.com' },
    } as never,
    account: {
      getUser: async () => ({ accessToken: 'tok', accountId: 'acc-1' }),
    } as never,
    appConfig: {
      oauth: { weixin: { appId: 'wx-app' } },
      payment: {
        apple: { appId: '6814303783' },
        paypal: {
          clientId: 'paypal-id',
          environment: 'https://www.sandbox.paypal.com',
        },
      },
    },
  })

describe('NativePay', () => {
  beforeEach(() => {
    post.mockReset()
    sign.mockClear()
    httpGet.mockReset()
    aliPay.mockClear()
    weChatPay.mockClear()
    googlePay.mockClear()
    openInWebView.mockClear()
    openInExternalBrowser.mockClear()
    addAppListener.mockReset()
    addAppListener.mockImplementation(async () => ({ remove: vi.fn(async () => undefined) }))
    addListener.mockClear()
    removeAllListeners.mockClear()
    closeBrowser.mockClear()
  })

  afterEach(() => {
    delete (globalThis as { CdvPurchase?: unknown }).CdvPurchase
  })

  it('prepares Alipay with prepareorder, GETs execute, then polls checkorder', async () => {
    post
      .mockResolvedValueOnce({ success: true, data: '88' })
      .mockResolvedValueOnce({ success: true, data: 1 })
    httpGet.mockResolvedValue({ success: true, data: 'alipay-order-info' })
    const onApprove = vi.fn()
    const payment = createPay()
    const result = await payment.purchase('alipay', '3', 'sku-1', { onApprove })
    expect(result).toMatchObject({ from: 'native', status: 'pending', orderId: '88' })
    expect(post).toHaveBeenNthCalledWith(
      1,
      '/reader/pay/prepareorder',
      { paymentPlatform: 'alipay', goodsId: '3', skuId: 'sku-1' },
      true,
    )
    expect(post.mock.calls.some((call) => call[0] === '/reader/pay/prepare')).toBe(false)
    expect(httpGet).toHaveBeenCalledWith(expect.stringContaining('/reader/pay/execute'))
    expect(httpGet).toHaveBeenCalledWith(expect.stringContaining('orderId=88'))
    expect(aliPay).toHaveBeenCalledWith({ orderInfo: 'alipay-order-info' })
    await vi.waitFor(() => {
      expect(onApprove).toHaveBeenCalledWith('88')
    })
    payment.cancel()
  })

  it('assembles WeChat PayReq fields and does not call googlePay', async () => {
    post
      .mockResolvedValueOnce({ success: true, data: '91' })
      .mockResolvedValueOnce({
        success: true,
        data: {
          prepayid: 'prepay-1',
          partnerid: 'partner-1',
          noncestr: 'nonce-1',
          timestamp: '1700000000',
          sign: 'sign-1',
        },
      })
      .mockResolvedValueOnce({ success: true, data: 1 })
    const onApprove = vi.fn()
    const payment = createPay()
    await payment.purchase('wechatpay', '3', 'sku-1', { onApprove })
    expect(weChatPay).toHaveBeenCalledWith({
      appId: 'wx-app',
      payRequestJson: JSON.stringify({
        appId: 'wx-app',
        partnerId: 'partner-1',
        prepayId: 'prepay-1',
        packageValue: 'Sign=WXPay',
        nonceStr: 'nonce-1',
        timeStamp: '1700000000',
        sign: 'sign-1',
      }),
    })
    expect(googlePay).not.toHaveBeenCalled()
    await vi.waitFor(() => {
      expect(onApprove).toHaveBeenCalledWith('91')
    })
    payment.cancel()
  })

  it('orders Google Play through CdvPurchase instead of the unused plugin method', async () => {
    const order = vi.fn(async () => undefined)
    const register = vi.fn()
    const initialize = vi.fn(async () => undefined)
    ;(globalThis as { CdvPurchase: unknown }).CdvPurchase = {
      Platform: { APPLE_APPSTORE: 'ios-appstore', GOOGLE_PLAY: 'android-play' },
      ProductType: {
        PAID_SUBSCRIPTION: 'paid subscription',
        NON_CONSUMABLE: 'non consumable',
        CONSUMABLE: 'consumable',
      },
      store: {
        isReady: false,
        products: [],
        verbosity: 0,
        applicationUsername: '',
        register,
        initialize,
        get: () => ({ getOffer: () => ({ order }) }),
        findInLocalReceipts: () => undefined,
        restorePurchases: async () => undefined,
        when: () => {
          const chain = {
            updated: () => chain,
            receiptUpdated: () => chain,
            productUpdated: () => chain,
            initiated: () => chain,
            approved: () => chain,
            pending: () => chain,
            finished: () => chain,
            verified: () => chain,
            unverified: () => chain,
            receiptsReady: () => chain,
            receiptsVerified: () => chain,
          }
          return chain
        },
        error: () => undefined,
      },
    }
    const payment = createPay()
    const result = await payment.purchase('googlepay', '3', 'sku-1', {
      productId: 'keepcape.pro.month',
      buyType: 'subscription',
      products: [
        {
          productId: 'keepcape.pro.month',
          buyType: 'subscription',
          useType: 'consumable',
        },
      ],
    })
    expect(result).toMatchObject({ from: 'native', status: 'pending' })
    expect(googlePay).not.toHaveBeenCalled()
    expect(register).toHaveBeenCalledWith([
      {
        type: 'paid subscription',
        id: 'keepcape.pro.month',
        platform: 'android-play',
      },
    ])
    expect(initialize).toHaveBeenCalledWith(['android-play'])
    expect(order).toHaveBeenCalledWith({
      applicationUsername: 'acc-1',
      googlePlay: { accountId: 'acc-1' },
    })
  })

  it('verifies a later one-time purchase as purchaseType 1 after the store was initialized by a subscription', async () => {
    const order = vi.fn(async () => undefined)
    const register = vi.fn()
    const initialize = vi.fn(async () => undefined)
    let approved: ((transaction: unknown) => void) | undefined
    const store = {
      isReady: false,
      products: [] as unknown[],
      verbosity: 0,
      applicationUsername: '',
      register,
      initialize,
      get: () => ({ getOffer: () => ({ order }) }),
      findInLocalReceipts: () => undefined,
      restorePurchases: async () => undefined,
      when: () => {
        const chain = {
          updated: () => chain,
          receiptUpdated: () => chain,
          productUpdated: () => chain,
          initiated: () => chain,
          approved: (callback: (transaction: unknown) => void) => {
            approved = callback
            return chain
          },
          pending: () => chain,
          finished: () => chain,
          verified: () => chain,
          unverified: () => chain,
          receiptsReady: () => chain,
          receiptsVerified: () => chain,
        }
        return chain
      },
      error: () => undefined,
    }
    ;(globalThis as { CdvPurchase: unknown }).CdvPurchase = {
      Platform: { APPLE_APPSTORE: 'ios-appstore', GOOGLE_PLAY: 'android-play' },
      ProductType: {
        PAID_SUBSCRIPTION: 'paid subscription',
        NON_CONSUMABLE: 'non consumable',
        CONSUMABLE: 'consumable',
      },
      store,
    }
    const catalog = [
      {
        productId: 'keepcape.pro.month',
        buyType: 'subscription' as const,
        useType: 'consumable' as const,
      },
      {
        productId: 'keepcape.tokens.pack',
        buyType: 'onetime-purchase' as const,
        useType: 'consumable' as const,
      },
    ]
    post.mockResolvedValue({ success: true, data: 'order-1' })
    const payment = createPay()
    await payment.purchase('googlepay', '3', 'sku-sub', {
      productId: 'keepcape.pro.month',
      buyType: 'subscription',
      products: catalog,
    })
    store.isReady = true
    store.products = [{ id: 'keepcape.pro.month' }, { id: 'keepcape.tokens.pack' }]
    const onApprove = vi.fn()
    await payment.purchase('googlepay', '6', 'sku-pack', {
      productId: 'keepcape.tokens.pack',
      buyType: 'onetime-purchase',
      products: catalog,
      onApprove,
    })
    expect(register).toHaveBeenCalledTimes(1)
    approved?.({
      purchaseId: 'purchase-pack',
      products: [{ id: 'keepcape.tokens.pack' }],
      verify: vi.fn(async () => undefined),
    })
    await vi.waitFor(() => {
      expect(onApprove).toHaveBeenCalledWith('order-1')
    })
    expect(post).toHaveBeenCalledWith(
      '/reader/pay/VerifyReceipt/googlepay',
      {
        transactionid: 'purchase-pack',
        bundleId: '__LHX_READER_ANDROID_BUNDLE_ID__',
        purchaseType: 1,
      },
      true,
    )
    const verifySubscription = vi.fn(async () => undefined)
    approved?.({
      purchaseId: 'purchase-sub',
      products: [{ id: 'keepcape.pro.month' }],
      verify: verifySubscription,
    })
    await vi.waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        '/reader/pay/VerifyReceipt/googlepay',
        {
          transactionid: 'purchase-sub',
          bundleId: '__LHX_READER_ANDROID_BUNDLE_ID__',
          purchaseType: 2,
        },
        true,
      )
      expect(verifySubscription).toHaveBeenCalled()
    })
    await verifySubscription.mock.results[0]?.value
    expect(onApprove).toHaveBeenCalledTimes(1)
  })

  it('does not treat an owned subscription or an older unfinished transaction as the current token pack purchase', async () => {
    const order = vi.fn(async () => undefined)
    const register = vi.fn()
    const initialize = vi.fn(async () => undefined)
    let approved: ((transaction: unknown) => void) | undefined
    ;(globalThis as { CdvPurchase: unknown }).CdvPurchase = {
      Platform: { APPLE_APPSTORE: 'ios-appstore', GOOGLE_PLAY: 'android-play' },
      ProductType: {
        PAID_SUBSCRIPTION: 'paid subscription',
        NON_CONSUMABLE: 'non consumable',
        CONSUMABLE: 'consumable',
      },
      store: {
        isReady: false,
        products: [] as unknown[],
        verbosity: 0,
        applicationUsername: '',
        register,
        initialize,
        get: () => ({ getOffer: () => ({ order }) }),
        findInLocalReceipts: () => undefined,
        restorePurchases: async () => undefined,
        when: () => {
          const chain = {
            updated: () => chain,
            receiptUpdated: () => chain,
            productUpdated: () => chain,
            initiated: () => chain,
            approved: (callback: (transaction: unknown) => void) => {
              approved = callback
              return chain
            },
            pending: () => chain,
            finished: () => chain,
            verified: () => chain,
            unverified: () => chain,
            receiptsReady: () => chain,
            receiptsVerified: () => chain,
          }
          return chain
        },
        error: () => undefined,
      },
    }
    const catalog = [
      {
        productId: 'keepcape.pro.month',
        buyType: 'subscription' as const,
        useType: 'consumable' as const,
      },
      {
        productId: 'keepcape.tokens.pack',
        buyType: 'onetime-purchase' as const,
        useType: 'consumable' as const,
      },
    ]
    post.mockResolvedValue({ success: true, data: 'order-1' })
    const onApprove = vi.fn()
    const onError = vi.fn()
    const payment = createPay()
    await payment.purchase('googlepay', '6', 'sku-pack', {
      productId: 'keepcape.tokens.pack',
      buyType: 'onetime-purchase',
      products: catalog,
      onApprove,
      onError,
    })
    const verifySubscription = vi.fn(async () => undefined)
    approved?.({
      purchaseId: 'purchase-sub',
      products: [{ id: 'keepcape.pro.month' }],
      purchaseDate: new Date(Date.now() - 24 * 60 * 60 * 1000),
      verify: verifySubscription,
    })
    await vi.waitFor(() => {
      expect(post).toHaveBeenCalledWith(
        '/reader/pay/VerifyReceipt/googlepay',
        {
          transactionid: 'purchase-sub',
          bundleId: '__LHX_READER_ANDROID_BUNDLE_ID__',
          purchaseType: 2,
        },
        true,
      )
      expect(verifySubscription).toHaveBeenCalled()
    })
    await verifySubscription.mock.results[0]?.value
    expect(onApprove).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()

    const verifyUnfinished = vi.fn(async () => undefined)
    approved?.({
      transactionId: 'apple-unfinished',
      products: [{ id: 'keepcape.tokens.pack' }],
      purchaseDate: new Date(Date.now() - 60_000),
      verify: verifyUnfinished,
    })
    await vi.waitFor(() => {
      expect(verifyUnfinished).toHaveBeenCalled()
    })
    await verifyUnfinished.mock.results[0]?.value
    expect(onApprove).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()

    const verifyPack = vi.fn(async () => undefined)
    approved?.({
      purchaseId: 'purchase-pack',
      products: [{ id: 'keepcape.tokens.pack' }],
      verify: verifyPack,
    })
    await vi.waitFor(() => {
      expect(onApprove).toHaveBeenCalledTimes(1)
      expect(onApprove).toHaveBeenCalledWith('order-1')
    })
    expect(onError).not.toHaveBeenCalled()
    expect(verifyPack).toHaveBeenCalled()
  })

  it('claims an unexpired subscription instead of starting a new order', async () => {
    const order = vi.fn(async () => undefined)
    let approved: ((transaction: unknown) => void) | undefined
    installStore({
      order,
      restorePurchases: async () => {
        approved?.({
          purchaseId: 'existing-sub',
          products: [{ id: 'keepcape.pro.month' }],
          expirationDate: new Date(Date.now() + 86_400_000),
          purchaseDate: new Date(Date.now() - 86_400_000),
          verify: vi.fn(async () => undefined),
        })
      },
      onApproved: (callback) => {
        approved = callback
      },
    })
    post.mockResolvedValue({ success: true, data: 'order-restored' })
    const onApprove = vi.fn()
    const onError = vi.fn()
    const payment = createPay()
    await payment.purchase('googlepay', '3', 'sku-sub', {
      productId: 'keepcape.pro.month',
      buyType: 'subscription',
      products: [
        { productId: 'keepcape.pro.month', buyType: 'subscription', useType: 'consumable' },
      ],
      onApprove,
      onError,
    })
    expect(order).not.toHaveBeenCalled()
    expect(onApprove).toHaveBeenCalledWith('order-restored')
    expect(onError).not.toHaveBeenCalled()
  })

  it('stops subscription checkout when the purchase belongs to another account', async () => {
    const order = vi.fn(async () => undefined)
    let approved: ((transaction: unknown) => void) | undefined
    installStore({
      order,
      restorePurchases: async () => {
        approved?.({
          transactionId: 'bound-sub',
          products: [{ id: 'keepcape.pro.month' }],
          expirationDate: new Date(Date.now() + 86_400_000),
          verify: vi.fn(async () => undefined),
        })
      },
      onApproved: (callback) => {
        approved = callback
      },
    })
    post.mockResolvedValue({
      success: false,
      code: 430,
      description: 'This purchase is linked to another account.',
    })
    const onApprove = vi.fn()
    const onError = vi.fn()
    const payment = createPay()
    await payment.purchase('applepay', '3', 'sku-sub', {
      productId: 'keepcape.pro.month',
      buyType: 'subscription',
      products: [
        { productId: 'keepcape.pro.month', buyType: 'subscription', useType: 'consumable' },
      ],
      onApprove,
      onError,
    })
    expect(order).not.toHaveBeenCalled()
    expect(onApprove).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith('This purchase is linked to another account.')
  })

  it('orders again when the restored subscription is already expired', async () => {
    const order = vi.fn(async () => undefined)
    const finish = vi.fn(async () => undefined)
    let approved: ((transaction: unknown) => void) | undefined
    installStore({
      order,
      restorePurchases: async () => {
        approved?.({
          purchaseId: 'expired-sub',
          products: [{ id: 'keepcape.pro.month' }],
          expirationDate: new Date(Date.now() - 86_400_000),
          finish,
        })
      },
      onApproved: (callback) => {
        approved = callback
      },
    })
    const payment = createPay()
    await payment.purchase('googlepay', '3', 'sku-sub', {
      productId: 'keepcape.pro.month',
      buyType: 'subscription',
      products: [
        { productId: 'keepcape.pro.month', buyType: 'subscription', useType: 'consumable' },
      ],
    })
    expect(order).toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
    expect(finish).not.toHaveBeenCalled()
  })

  it('does not finish a different unfinished purchase while linking a subscription', async () => {
    const order = vi.fn(async () => undefined)
    const finish = vi.fn(async () => undefined)
    let approved: ((transaction: unknown) => void) | undefined
    installStore({
      order,
      restorePurchases: async () => {
        approved?.({
          purchaseId: 'pending-pack',
          products: [{ id: 'keepcape.tokens.pack' }],
          finish,
        })
      },
      onApproved: (callback) => {
        approved = callback
      },
    })
    const payment = createPay()
    await payment.purchase('googlepay', '3', 'sku-sub', {
      productId: 'keepcape.pro.month',
      buyType: 'subscription',
      products: [
        { productId: 'keepcape.pro.month', buyType: 'subscription', useType: 'consumable' },
        { productId: 'keepcape.tokens.pack', buyType: 'onetime-purchase', useType: 'consumable' },
      ],
    })
    expect(finish).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
    expect(order).toHaveBeenCalled()
  })

  it('initializes the store and verifies receipts when restoring purchases', async () => {
    const order = vi.fn(async () => undefined)
    const register = vi.fn()
    const initialize = vi.fn(async () => undefined)
    let approved: ((transaction: unknown) => void) | undefined
    ;(globalThis as { CdvPurchase: unknown }).CdvPurchase = {
      Platform: { APPLE_APPSTORE: 'ios-appstore', GOOGLE_PLAY: 'android-play' },
      ProductType: {
        PAID_SUBSCRIPTION: 'paid subscription',
        NON_CONSUMABLE: 'non consumable',
        CONSUMABLE: 'consumable',
      },
      store: {
        isReady: false,
        products: [],
        verbosity: 0,
        applicationUsername: '',
        register,
        initialize,
        get: () => ({ getOffer: () => ({ order }) }),
        findInLocalReceipts: () => undefined,
        restorePurchases: async () => {
          approved?.({
            transactionId: 'restored-sub',
            products: [{ id: 'keepcape.pro.month' }],
            expirationDate: new Date(Date.now() + 86_400_000),
            verify: vi.fn(async () => undefined),
          })
        },
        when: () => {
          const chain = {
            updated: () => chain,
            receiptUpdated: () => chain,
            productUpdated: () => chain,
            initiated: () => chain,
            approved: (callback: (transaction: unknown) => void) => {
              approved = callback
              return chain
            },
            pending: () => chain,
            finished: () => chain,
            verified: () => chain,
            unverified: () => chain,
            receiptsReady: () => chain,
            receiptsVerified: () => chain,
          }
          return chain
        },
        error: () => undefined,
      },
    }
    post.mockResolvedValue({ success: true, data: 'order-restored' })
    const payment = createPay()
    const restored = await payment.restoreCompletedTransactions([
      { productId: 'keepcape.pro.month', buyType: 'subscription', useType: 'consumable' },
      { productId: 'keepcape.tokens.pack', buyType: 'onetime-purchase', useType: 'consumable' },
    ])
    expect(restored).toBe(true)
    expect(register).toHaveBeenCalledWith([
      { type: 'paid subscription', id: 'keepcape.pro.month', platform: 'ios-appstore' },
      { type: 'consumable', id: 'keepcape.tokens.pack', platform: 'ios-appstore' },
    ])
    expect(initialize).toHaveBeenCalledWith(['ios-appstore'])
    expect(order).not.toHaveBeenCalled()
    expect(post).toHaveBeenCalledWith(
      '/reader/pay/VerifyReceipt/applepay',
      {
        transactionid: 'restored-sub',
        bundleId: '__LHX_READER_BUNDLE_ID__',
        purchaseType: 2,
      },
      true,
    )
  })

  it('opens the App Store redeem link for an Apple offer code and verifies after resume', async () => {
    const order = vi.fn(async () => undefined)
    let approved: ((transaction: unknown) => void) | undefined
    let restores = 0
    let resume: (() => void) | undefined
    addAppListener.mockImplementation(async (_event: string, listener: () => void) => {
      resume = listener
      return { remove: vi.fn(async () => undefined) }
    })
    installStore({
      order,
      restorePurchases: async () => {
        restores += 1
        if (restores < 2) {
          return
        }
        approved?.({
          transactionId: 'redeemed-sub',
          products: [{ id: 'keepcape.pro.month' }],
          purchaseDate: new Date(),
          expirationDate: new Date(Date.now() + 86_400_000),
          verify: vi.fn(async () => undefined),
        })
      },
      onApproved: (callback) => {
        approved = callback
      },
    })
    post
      .mockResolvedValueOnce({
        success: true,
        data: {
          orderId: '441',
          appleCustomCode: 'SUMMER25',
          appleOfferId: 'offer-resource',
        },
      })
      .mockResolvedValue({ success: true, data: '441' })
    const onApprove = vi.fn()
    const payment = createPay()
    const result = await payment.purchase('applepay', '3', 'sku-sub', {
      productId: 'keepcape.pro.month',
      promotionCode: 'FRIEND',
      buyType: 'subscription',
      products: [
        { productId: 'keepcape.pro.month', buyType: 'subscription', useType: 'consumable' },
      ],
      onApprove,
    })
    expect(result).toMatchObject({ from: 'native', status: 'pending' })
    expect(order).not.toHaveBeenCalled()
    expect(openInExternalBrowser).toHaveBeenCalledWith({
      url: 'https://apps.apple.com/redeem?ctx=offercodes&id=6814303783&code=SUMMER25',
    })
    expect(resume).toEqual(expect.any(Function))
    resume?.()
    await vi.waitFor(() => {
      expect(onApprove).toHaveBeenCalledWith('441')
    })
    expect(post).toHaveBeenCalledWith(
      '/reader/pay/VerifyReceipt/applepay',
      {
        transactionid: 'redeemed-sub',
        bundleId: '__LHX_READER_BUNDLE_ID__',
        purchaseType: 2,
      },
      true,
    )
  })

  it('orders the Google Play offer token that matches the store offer id', async () => {
    const order = vi.fn(async () => undefined)
    const discounted = {
      id: 'play.pro.month@monthly@poffer1',
      token: 'offer-token-1',
      pricingPhases: [{ price: '$7.99', priceMicros: 7_990_000, currency: 'USD' }],
      order,
    }
    installStore({
      order,
      get: () => ({
        offers: [discounted],
        getOffer: (id?: string) => (id === discounted.id ? discounted : undefined),
      }),
    })
    post.mockResolvedValueOnce({
      success: true,
      data: {
        orderId: '501',
        googleOfferId: 'poffer1',
        googleProductId: 'play.pro.month',
        googleBasePlanId: 'monthly',
      },
    })
    const payment = createPay()
    const result = await payment.purchase('googlepay', '3', 'sku-sub', {
      productId: 'keepcape.pro.month',
      promotionCode: 'FRIEND',
      buyType: 'subscription',
      products: [
        { productId: 'keepcape.pro.month', buyType: 'subscription', useType: 'consumable' },
      ],
    })
    expect(result).toMatchObject({ from: 'native', status: 'pending' })
    expect(order).toHaveBeenCalledWith({
      applicationUsername: 'acc-1',
      googlePlay: { accountId: 'acc-1', offerToken: 'offer-token-1' },
    })
  })

  it('reports a store order error instead of leaving checkout waiting', async () => {
    const order = vi.fn(async () => ({ isError: true, message: 'Missing discount' }))
    installStore({ order })
    const onError = vi.fn()
    const payment = createPay()
    const result = await payment.purchase('applepay', '3', 'sku-1', {
      productId: 'keepcape.pro.month',
      buyType: 'onetime-purchase',
      products: [
        { productId: 'keepcape.pro.month', buyType: 'onetime-purchase', useType: 'consumable' },
      ],
      onError,
    })
    expect(result).toMatchObject({ from: 'native', status: 'pending' })
    expect(onError).toHaveBeenCalledWith('Missing discount')
    expect(openInExternalBrowser).not.toHaveBeenCalled()
  })

  it('refuses an Apple offer code when the App Store id is missing', async () => {
    installStore({})
    post.mockResolvedValueOnce({
      success: true,
      data: { orderId: '442', appleCustomCode: 'SUMMER25' },
    })
    const payment = new NativePay({
      apiClient: {
        post,
        sign,
        get: vi.fn(),
        httpClient: { get: httpGet },
        apiSettings: { endPoint: 'https://gw-test.keepcape.com' },
      } as never,
      account: {
        getUser: async () => ({ accessToken: 'tok', accountId: 'acc-1' }),
      } as never,
      appConfig: {
        payment: { paypal: { clientId: 'paypal-id', environment: 'https://www.sandbox.paypal.com' } },
      },
    })
    await expect(
      payment.purchase('applepay', '3', 'sku-1', {
        productId: 'keepcape.pro.month',
        promotionCode: 'FRIEND',
        buyType: 'onetime-purchase',
        products: [
          { productId: 'keepcape.pro.month', buyType: 'onetime-purchase', useType: 'consumable' },
        ],
      }),
    ).rejects.toThrow('missing apple appId')
    expect(openInExternalBrowser).not.toHaveBeenCalled()
  })

  it('reads the formatted store price and reuses a quoted Google offer order', async () => {
    const order = vi.fn(async () => undefined)
    const offer = {
      id: 'keepcape.pro.month@monthly@offer-1',
      token: 'token-1',
      pricingPhases: [{ price: '$7.99', priceMicros: 7_990_000, currency: 'USD' }],
      order,
    }
    ;(globalThis as { CdvPurchase: unknown }).CdvPurchase = {
      Platform: { APPLE_APPSTORE: 'ios-appstore', GOOGLE_PLAY: 'android-play' },
      ProductType: {
        PAID_SUBSCRIPTION: 'paid subscription',
        NON_CONSUMABLE: 'non consumable',
        CONSUMABLE: 'consumable',
      },
      store: {
        isReady: false,
        products: [],
        verbosity: 0,
        applicationUsername: '',
        register: vi.fn(),
        initialize: vi.fn(async () => undefined),
        get: () => ({
          pricing: { price: '$9.99', priceMicros: 9_990_000, currency: 'USD' },
          offers: [offer],
          getOffer: () => offer,
        }),
        findInLocalReceipts: () => undefined,
        restorePurchases: async () => undefined,
        when: () => {
          const chain = {
            updated: () => chain,
            receiptUpdated: () => chain,
            productUpdated: () => chain,
            initiated: () => chain,
            approved: () => chain,
            pending: () => chain,
            finished: () => chain,
            verified: () => chain,
            unverified: () => chain,
            receiptsReady: () => chain,
            receiptsVerified: () => chain,
          }
          return chain
        },
        error: () => undefined,
      },
    }
    post.mockResolvedValue({
      success: true,
      data: {
        orderId: '77',
        googleOfferId: 'offer-1',
        googleProductId: 'keepcape.pro.month',
        googleBasePlanId: 'monthly',
      },
    })
    const payment = createPay()
    const products = [
      {
        productId: 'keepcape.pro.month',
        buyType: 'subscription' as const,
        useType: 'consumable' as const,
      },
    ]
    await expect(payment.listStorePrices(products, 'googlepay')).resolves.toEqual([
      {
        productId: 'keepcape.pro.month',
        formattedPrice: '$9.99',
        amount: 9.99,
        currencyCode: 'USD',
      },
    ])
    await expect(
      payment.quoteStoreOfferPrice({
        platform: 'googlepay',
        goodsId: '3',
        skuId: 'sku-1',
        promotionCode: 'SAVE',
        productId: 'keepcape.pro.month',
        products,
      }),
    ).resolves.toEqual({
      productId: 'keepcape.pro.month',
      formattedPrice: '$7.99',
      amount: 7.99,
      currencyCode: 'USD',
    })
    await payment.purchase('googlepay', '3', 'sku-1', {
      productId: 'keepcape.pro.month',
      buyType: 'subscription',
      promotionCode: 'SAVE',
      products,
    })
    expect(post).toHaveBeenCalledTimes(1)
    expect(order).toHaveBeenCalledWith({
      applicationUsername: 'acc-1',
      googlePlay: { accountId: 'acc-1', offerToken: 'token-1' },
    })
  })

  it('does not order a Google offer when its price cannot be read', async () => {
    const order = vi.fn(async () => undefined)
    installStore({
      order,
      get: () => ({
        offers: [
          {
            id: 'keepcape.pro.month@monthly@offer-1',
            token: 'token-1',
            pricingPhases: [],
            order,
          },
        ],
        getOffer: () => ({ token: 'token-1', pricingPhases: [], order }),
      }),
    })
    post.mockResolvedValue({
      success: true,
      data: {
        orderId: '77',
        googleOfferId: 'offer-1',
        googleProductId: 'keepcape.pro.month',
        googleBasePlanId: 'monthly',
      },
    })
    const products = [
      {
        productId: 'keepcape.pro.month',
        buyType: 'subscription' as const,
        useType: 'consumable' as const,
      },
    ]
    const payment = createPay()
    await expect(
      payment.quoteStoreOfferPrice({
        platform: 'googlepay',
        goodsId: '3',
        skuId: 'sku-1',
        promotionCode: 'SAVE',
        productId: 'keepcape.pro.month',
        products,
      }),
    ).resolves.toBeNull()
    const onError = vi.fn()
    await payment.purchase('googlepay', '3', 'sku-1', {
      productId: 'keepcape.pro.month',
      buyType: 'subscription',
      promotionCode: 'SAVE',
      products,
      onError,
    })
    expect(order).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith('missing store offer')
  })
})

const installStore = (options: {
  order?: ReturnType<typeof vi.fn>
  restorePurchases?: () => Promise<unknown>
  onApproved?: (callback: (transaction: unknown) => void) => void
  get?: () => {
    offers?: {
      id?: string
      token?: string
      pricingPhases?: { price?: string }[]
      order: (opts: unknown) => Promise<unknown>
    }[]
    getOffer?: (id?: string) => {
      token?: string
      pricingPhases?: { price?: string }[]
      order: (opts: unknown) => Promise<unknown>
    } | undefined
  }
}) => {
  const order = options.order ?? vi.fn(async () => undefined)
  ;(globalThis as { CdvPurchase: unknown }).CdvPurchase = {
    Platform: { APPLE_APPSTORE: 'ios-appstore', GOOGLE_PLAY: 'android-play' },
    ProductType: {
      PAID_SUBSCRIPTION: 'paid subscription',
      NON_CONSUMABLE: 'non consumable',
      CONSUMABLE: 'consumable',
    },
    store: {
      isReady: false,
      products: [],
      verbosity: 0,
      applicationUsername: '',
      register: vi.fn(),
      initialize: vi.fn(async () => undefined),
      get: options.get ?? (() => ({ getOffer: () => ({ order }) })),
      findInLocalReceipts: () => undefined,
      restorePurchases: options.restorePurchases ?? (async () => undefined),
      when: () => {
        const chain = {
          updated: () => chain,
          receiptUpdated: () => chain,
          productUpdated: () => chain,
          initiated: () => chain,
          approved: (callback: (transaction: unknown) => void) => {
            options.onApproved?.(callback)
            return chain
          },
          pending: () => chain,
          finished: () => chain,
          verified: () => chain,
          unverified: () => chain,
          receiptsReady: () => chain,
          receiptsVerified: () => chain,
        }
        return chain
      },
      error: () => undefined,
    },
  }
}
