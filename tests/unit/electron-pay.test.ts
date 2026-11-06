import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { APPLE_PREPARED_ORDER_KEY } from '../../src/payment/applePreparedOrder'
import { ApiBridgeKeys } from '../../src-electron/src/ApiBridgeKeys'
import { ElectronPay } from '../../src-electron/src/ElectronPay'

type IpcListener = (event: unknown, payload: unknown) => void

const post = vi.fn()
const listeners = new Map<string, IpcListener[]>()
const invoke = vi.fn()
const send = vi.fn()

const localApi = {
  invoke,
  send,
  on: (channel: string, listener: IpcListener) => {
    const current = listeners.get(channel) ?? []
    current.push(listener)
    listeners.set(channel, current)
  },
}

const emit = (channel: string, payload: unknown) => {
  for (const listener of listeners.get(channel) ?? []) {
    listener({}, payload)
  }
}

const installLocalStorage = () => {
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, String(value))
    },
    removeItem: (key: string) => {
      values.delete(key)
    },
    clear: () => {
      values.clear()
    },
  }
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: storage,
  })
}

const createPay = (appConfig: Record<string, unknown> = {}) =>
  new ElectronPay({
    apiClient: {
      post,
      sign: async (parameters: Record<string, unknown>) => ({
        ...parameters,
        X_Public_Token: 'sig',
      }),
      apiSettings: { endPoint: 'https://gw-test.keepcape.com' },
    } as never,
    account: {
      getUser: async () => ({ accessToken: 'tok', accountId: 'acc-1' }),
    } as never,
    appConfig: appConfig as never,
  })

const appleAppConfig = {
  payment: { apple: { appId: '6814303783' } },
}

describe('ElectronPay', () => {
  beforeEach(() => {
    listeners.clear()
    invoke.mockReset()
    send.mockReset()
    post.mockReset()
    installLocalStorage()
    invoke.mockImplementation(async (channel: string) => {
      if (channel === ApiBridgeKeys.CanMakePaymentsKey) {
        return true
      }
      if (channel === ApiBridgeKeys.PurchaseProductKey) {
        return true
      }
      return undefined
    })
    window.localApi = localApi as never
  })

  afterEach(() => {
    delete (window as { localApi?: unknown }).localApi
  })

  it('starts an Apple Pay purchase through the main-process bridge', async () => {
    const payment = createPay()
    const result = await payment.purchase('applepay', '3', 'sku-1', {
      productId: 'keepcape.pro.month',
      buyType: 'subscription',
    })
    expect(result).toEqual({ from: 'native', status: 'pending' })
    expect(invoke).toHaveBeenNthCalledWith(1, ApiBridgeKeys.CanMakePaymentsKey)
    expect(invoke).toHaveBeenNthCalledWith(2, ApiBridgeKeys.PurchaseProductKey, 'keepcape.pro.month', {
      quantity: 1,
      userId: 'acc-1',
    })
    expect(post).not.toHaveBeenCalled()
  })

  it('verifies the receipt and approves the current purchase', async () => {
    post.mockResolvedValueOnce({ success: true, data: 'order-1' })
    const onApprove = vi.fn()
    const payment = createPay()
    await payment.purchase('applepay', '3', 'sku-1', {
      productId: 'keepcape.pro.month',
      buyType: 'subscription',
      onApprove,
    })
    const transaction = {
      transactionIdentifier: 'tx-new',
      originalTransactionIdentifier: 'tx-original',
      transactionDate: new Date().toISOString(),
      payment: { productIdentifier: 'keepcape.pro.month' },
    }
    emit(ApiBridgeKeys.VerifyReceiptKey, {
      productId: 'keepcape.pro.month',
      transaction,
    })
    await vi.waitFor(() => {
      expect(onApprove).toHaveBeenCalledWith('order-1')
    })
    expect(post).toHaveBeenCalledWith(
      '/reader/pay/VerifyReceipt/applepay',
      {
        transactionid: 'tx-original',
        bundleId: 'com.keepcape.reader',
        purchaseType: 2,
      },
      true,
    )
    expect(send).toHaveBeenCalledWith(ApiBridgeKeys.VerifyReceiptResultKey, {
      success: true,
      data: { transaction },
    })
  })

  it('treats Apple payment cancellation as a cancel', async () => {
    const onCancel = vi.fn()
    const onError = vi.fn()
    const payment = createPay()
    await payment.purchase('applepay', '3', 'sku-1', {
      productId: 'keepcape.pro.month',
      onCancel,
      onError,
    })
    emit(ApiBridgeKeys.PurchaseFailedKey, {
      productId: 'keepcape.pro.month',
      errorCode: 2,
      errorMessage: 'cancelled',
    })
    await vi.waitFor(() => {
      expect(onCancel).toHaveBeenCalledOnce()
    })
    expect(onError).not.toHaveBeenCalled()
  })

  it('keeps Alipay on the web prepareorder flow', async () => {
    post
      .mockResolvedValueOnce({ success: true, data: '88' })
      .mockResolvedValueOnce({ success: true, data: 1 })
    const payWindow = { location: { href: '' }, close: vi.fn() }
    const payment = createPay()
    const result = await payment.purchase('alipay', '3', 'sku-1', {
      payWindow: payWindow as never,
    })
    expect(result).toMatchObject({ from: 'web', type: 'redirect', orderId: '88' })
    expect(post).toHaveBeenNthCalledWith(
      1,
      '/reader/pay/prepareorder',
      { paymentPlatform: 'alipay', goodsId: '3', skuId: 'sku-1' },
      true,
    )
    expect(invoke).not.toHaveBeenCalled()
    payment.cancel()
  })

  it('opens the App Store redeem link for an Apple offer code', async () => {
    post.mockResolvedValueOnce({
      success: true,
      data: { orderId: '441', appleCustomCode: 'SUMMER25', appleOfferId: 'offer-resource' },
    })
    const payment = createPay(appleAppConfig)
    const result = await payment.purchase('applepay', '3', 'sku-sub', {
      productId: 'keepcape.pro.month',
      promotionCode: 'FRIEND',
      buyType: 'subscription',
    })
    expect(result).toEqual({ from: 'native', status: 'pending' })
    expect(post).toHaveBeenCalledWith(
      '/reader/pay/prepareorder',
      {
        paymentPlatform: 'applepay',
        goodsId: '3',
        skuId: 'sku-sub',
        promotionCode: 'FRIEND',
      },
      true,
    )
    expect(invoke).toHaveBeenCalledWith(
      ApiBridgeKeys.OpenExternalKey,
      'https://apps.apple.com/redeem?ctx=offercodes&id=6814303783&code=SUMMER25',
    )
    expect(invoke).not.toHaveBeenCalledWith(
      ApiBridgeKeys.PurchaseProductKey,
      expect.anything(),
      expect.anything(),
    )
    payment.cancel()
  })

  it('restores purchases after returning from offer redemption and approves once', async () => {
    post
      .mockResolvedValueOnce({
        success: true,
        data: { orderId: '441', appleCustomCode: 'SUMMER25' },
      })
      .mockResolvedValue({ success: true, data: '441' })
    const onApprove = vi.fn()
    const payment = createPay(appleAppConfig)
    await payment.purchase('applepay', '3', 'sku-sub', {
      productId: 'keepcape.pro.month',
      promotionCode: 'FRIEND',
      buyType: 'subscription',
      onApprove,
    })
    window.dispatchEvent(new Event('focus'))
    expect(invoke).not.toHaveBeenCalledWith(ApiBridgeKeys.RestoreCompletedTransactionsKey)
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
    expect(invoke).toHaveBeenCalledWith(ApiBridgeKeys.RestoreCompletedTransactionsKey)
    const historical = {
      transactionIdentifier: 'tx-old',
      originalTransactionIdentifier: 'tx-old',
      transactionDate: new Date(Date.now() - 86_400_000).toISOString(),
      payment: { productIdentifier: 'keepcape.pro.month' },
    }
    emit(ApiBridgeKeys.VerifyReceiptKey, {
      productId: 'keepcape.pro.month',
      transaction: historical,
    })
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledWith(ApiBridgeKeys.VerifyReceiptResultKey, {
        success: true,
        data: { transaction: historical },
      })
    })
    expect(post).toHaveBeenCalledWith(
      '/reader/pay/VerifyReceipt/applepay',
      expect.objectContaining({
        transactionid: 'tx-old',
        orderId: '441',
      }),
      true,
    )
    expect(window.localStorage.getItem(APPLE_PREPARED_ORDER_KEY)).toBe('441')
    expect(onApprove).not.toHaveBeenCalled()
    const redeemed = {
      transactionIdentifier: 'tx-redeemed',
      transactionDate: new Date().toISOString(),
      payment: { productIdentifier: 'keepcape.pro.month' },
    }
    emit(ApiBridgeKeys.VerifyReceiptKey, {
      productId: 'keepcape.pro.month',
      transaction: redeemed,
    })
    emit(ApiBridgeKeys.VerifyReceiptKey, {
      productId: 'keepcape.pro.month',
      transaction: { ...redeemed, transactionIdentifier: 'tx-redeemed-again' },
    })
    await vi.waitFor(() => {
      expect(onApprove).toHaveBeenCalledTimes(1)
    })
    expect(onApprove).toHaveBeenCalledWith('441')
    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
    expect(invoke).toHaveBeenCalledTimes(2)
    payment.cancel()
  })

  it('refuses an Apple offer code when the App Store id is missing', async () => {
    post.mockResolvedValueOnce({
      success: true,
      data: { orderId: '442', appleCustomCode: 'SUMMER25' },
    })
    const payment = createPay()
    await expect(
      payment.purchase('applepay', '3', 'sku-1', {
        productId: 'keepcape.pro.month',
        promotionCode: 'FRIEND',
        buyType: 'onetime-purchase',
      }),
    ).rejects.toThrow('missing apple appId')
    expect(invoke).not.toHaveBeenCalledWith(ApiBridgeKeys.OpenExternalKey, expect.anything())
  })

  it('restores an offer code when the document becomes visible again', async () => {
    post.mockResolvedValueOnce({
      success: true,
      data: { orderId: '441', appleCustomCode: 'SUMMER25' },
    })
    const payment = createPay(appleAppConfig)
    await payment.purchase('applepay', '3', 'sku-sub', {
      productId: 'keepcape.pro.month',
      promotionCode: 'FRIEND',
      buyType: 'subscription',
    })
    setVisibility('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    setVisibility('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(invoke).toHaveBeenCalledWith(ApiBridgeKeys.RestoreCompletedTransactionsKey)
    payment.cancel()
  })

  it('keeps the offer restore after checkout is closed', async () => {
    post.mockResolvedValueOnce({
      success: true,
      data: { orderId: '441', appleCustomCode: 'SUMMER25' },
    })
    const payment = createPay(appleAppConfig)
    await payment.purchase('applepay', '3', 'sku-sub', {
      productId: 'keepcape.pro.month',
      promotionCode: 'FRIEND',
      buyType: 'subscription',
    })
    window.dispatchEvent(new Event('blur'))
    payment.cancel()
    window.dispatchEvent(new Event('focus'))
    expect(invoke).toHaveBeenCalledWith(ApiBridgeKeys.RestoreCompletedTransactionsKey)
    payment.cancel()
  })

  it('sends the latest prepared order on a manual restore and clears it only when consumed', async () => {
    window.localStorage.setItem(APPLE_PREPARED_ORDER_KEY, '441')
    post.mockResolvedValueOnce({
      success: true,
      data: { orderId: '900', preparedOrderConsumed: false },
    })
    const payment = createPay()
    const first = payment.restoreCompletedTransactions()
    emit(ApiBridgeKeys.VerifyReceiptKey, {
      productId: 'keepcape.pro.month',
      transaction: {
        transactionIdentifier: 'tx-old',
        originalTransactionIdentifier: 'tx-old',
        transactionDate: new Date().toISOString(),
        payment: { productIdentifier: 'keepcape.pro.month' },
      },
    })
    await expect(first).resolves.toBe(true)
    expect(post).toHaveBeenCalledWith(
      '/reader/pay/VerifyReceipt/applepay',
      expect.objectContaining({ transactionid: 'tx-old', orderId: '441' }),
      true,
    )
    expect(window.localStorage.getItem(APPLE_PREPARED_ORDER_KEY)).toBe('441')

    post.mockResolvedValueOnce({
      success: true,
      data: { orderId: '441', preparedOrderConsumed: true },
    })
    const second = payment.restoreCompletedTransactions()
    emit(ApiBridgeKeys.VerifyReceiptKey, {
      productId: 'keepcape.pro.month',
      transaction: {
        transactionIdentifier: 'tx-new',
        originalTransactionIdentifier: 'tx-new',
        transactionDate: new Date().toISOString(),
        payment: { productIdentifier: 'keepcape.pro.month' },
      },
    })
    await expect(second).resolves.toBe(true)
    expect(window.localStorage.getItem(APPLE_PREPARED_ORDER_KEY)).toBeNull()
  })

  it('returns formatted App Store prices from the main process', async () => {
    invoke.mockImplementation(async (channel: string) => {
      if (channel === ApiBridgeKeys.GetStoreProductsKey) {
        return [
          {
            productId: 'keepcape.pro.month',
            formattedPrice: '$9.99',
            amount: 9.99,
            currencyCode: 'USD',
          },
          { productId: 'missing', formattedPrice: '  ' },
        ]
      }
      return undefined
    })
    const payment = createPay()
    await expect(
      payment.listStorePrices([
        { productId: 'keepcape.pro.month', buyType: 'subscription', useType: 'consumable' },
      ]),
    ).resolves.toEqual([
      {
        productId: 'keepcape.pro.month',
        formattedPrice: '$9.99',
        amount: 9.99,
        currencyCode: 'USD',
      },
    ])
    expect(invoke).toHaveBeenCalledWith(ApiBridgeKeys.GetStoreProductsKey, ['keepcape.pro.month'])
    await expect(
      payment.quoteStoreOfferPrice({
        platform: 'applepay',
        goodsId: '3',
        skuId: 'sku-1',
        promotionCode: 'SAVE',
        productId: 'keepcape.pro.month',
      }),
    ).resolves.toBeNull()
  })

  it('returns false when restore receives no verified transaction', async () => {
    vi.useFakeTimers()
    try {
      const payment = createPay()
      const pending = payment.restoreCompletedTransactions()
      await vi.advanceTimersByTimeAsync(20_000)
      await expect(pending).resolves.toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})

const setVisibility = (value: DocumentVisibilityState) => {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => value,
  })
}
