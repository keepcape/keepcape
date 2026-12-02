import { afterEach, describe, expect, it, vi } from 'vitest'
import { HarmonyPay } from '../../src-harmony/src/HarmonyPay'

const callHarmony = vi.fn()

vi.mock('../../src-harmony/src/HarmonyBridge', () => ({
  callHarmony: (...args: unknown[]) => callHarmony(...args),
  onHarmonyEvent: () => () => undefined,
}))

const post = vi.fn()

const createPay = () =>
  new HarmonyPay({
    apiClient: {
      post,
      sign: vi.fn(async (parameters: Record<string, unknown>) => parameters),
      httpClient: { get: vi.fn() },
      apiSettings: { endPoint: 'https://gw-test.keepcape.com' },
    } as never,
    account: {
      getUser: async () => ({ accessToken: 'tok' }),
    } as never,
    appConfig: {} as never,
  })

const ticket = {
  cancelled: false,
  purchaseOrderId: 'order-hw-1',
  purchaseToken: 'token-1',
  jwsPurchaseOrder: 'header.payload.sig',
  productId: 'plan-basic',
  productType: 0,
  developerPayload: '16',
}

describe('HarmonyPay', () => {
  afterEach(() => {
    callHarmony.mockReset()
    post.mockReset()
  })

  it('buys a Huawei consumable and finishes it after the receipt is accepted', async () => {
    callHarmony.mockImplementation(async (method: string) => {
      if (method === 'createIapPurchase') {
        return ticket
      }
      return null
    })
    post
      .mockResolvedValueOnce({ success: true, data: '16' })
      .mockResolvedValueOnce({ success: true, data: '16' })
    const onApprove = vi.fn()
    const onChecking = vi.fn()
    const payment = createPay()
    const result = await payment.purchase('huaweipay', '3', 'sku-1', {
      productId: 'plan-basic',
      buyType: 'onetime-purchase',
      onApprove,
      onChecking,
    })
    expect(result).toMatchObject({ from: 'native', status: 'success', orderId: '16' })
    expect(post).toHaveBeenNthCalledWith(
      1,
      '/reader/pay/prepareorder',
      { paymentPlatform: 'huaweipay', goodsId: '3', skuId: 'sku-1' },
      true,
    )
    expect(callHarmony).toHaveBeenCalledWith('createIapPurchase', {
      productId: 'plan-basic',
      buyType: 'onetime-purchase',
      developerPayload: '16',
    })
    expect(onChecking).toHaveBeenCalledWith('16')
    expect(post).toHaveBeenNthCalledWith(
      2,
      '/reader/pay/VerifyReceipt/huaweipay',
      expect.objectContaining({
        transactionId: 'order-hw-1',
        orderId: '16',
        bundleId: 'com.keepcape.reader',
        purchaseType: 1,
        jwsPurchaseOrder: 'header.payload.sig',
        purchaseToken: 'token-1',
      }),
      true,
    )
    expect(callHarmony).toHaveBeenCalledWith('finishIapPurchase', {
      buyType: 'onetime-purchase',
      purchaseToken: 'token-1',
      purchaseOrderId: 'order-hw-1',
    })
    expect(onApprove).toHaveBeenCalledWith('16')
  })

  it('does not verify a purchase the user cancelled', async () => {
    callHarmony.mockResolvedValue({ cancelled: true })
    post.mockResolvedValueOnce({ success: true, data: '18' })
    const onCancel = vi.fn()
    const payment = createPay()
    const result = await payment.purchase('huaweipay', '3', 'sku-1', {
      productId: 'plan-basic',
      onCancel,
    })
    expect(result).toMatchObject({ status: 'pending', orderId: '18' })
    expect(onCancel).toHaveBeenCalledOnce()
    expect(post).toHaveBeenCalledTimes(1)
    expect(callHarmony).not.toHaveBeenCalledWith('finishIapPurchase', expect.anything())
  })

  it('leaves an unfinished purchase when receipt verification fails', async () => {
    callHarmony.mockResolvedValue(ticket)
    post
      .mockResolvedValueOnce({ success: true, data: '16' })
      .mockResolvedValueOnce({ success: false, description: '华为支付校验失败' })
    const payment = createPay()
    await expect(payment.purchase('huaweipay', '3', 'sku-1', { productId: 'plan-basic' })).rejects.toThrow(
      '华为支付校验失败',
    )
    expect(callHarmony).not.toHaveBeenCalledWith('finishIapPurchase', expect.anything())
  })

  it('lists Huawei store prices', async () => {
    callHarmony.mockResolvedValue([
      { productId: 'plan-basic', formattedPrice: '¥12.00', amount: 12, currencyCode: 'CNY' },
      { productId: 'plan-empty', formattedPrice: '  ' },
    ])
    const payment = createPay()
    await expect(payment.listStorePrices([
      { productId: 'plan-basic', buyType: 'onetime-purchase', useType: 'consumable' },
    ])).resolves.toEqual([
      { productId: 'plan-basic', formattedPrice: '¥12.00', amount: 12, currencyCode: 'CNY' },
    ])
    expect(callHarmony).toHaveBeenCalledWith('queryIapProducts', {
      productsJson: JSON.stringify([
        { productId: 'plan-basic', buyType: 'onetime-purchase', useType: 'consumable' },
      ]),
    })
  })

  it('restores an unfinished subscription without a new order', async () => {
    callHarmony.mockImplementation(async (method: string) => {
      if (method === 'queryIapPurchases') {
        return [{ ...ticket, productType: 2, developerPayload: '21', productId: 'plan-sub' }]
      }
      return null
    })
    post.mockResolvedValue({ success: true, data: '21' })
    const payment = createPay()
    await expect(payment.restoreCompletedTransactions([
      { productId: 'plan-sub', buyType: 'subscription', useType: 'consumable' },
    ])).resolves.toBe(true)
    expect(post).toHaveBeenCalledWith(
      '/reader/pay/VerifyReceipt/huaweipay',
      expect.objectContaining({ orderId: '21', purchaseType: 2, transactionId: 'order-hw-1' }),
      true,
    )
    expect(callHarmony).toHaveBeenCalledWith('finishIapPurchase', expect.objectContaining({
      buyType: 'subscription',
      purchaseOrderId: 'order-hw-1',
    }))
  })
})
