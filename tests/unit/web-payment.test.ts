import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebPayment } from '@/payment/WebPayment'

const paypalHarness = vi.hoisted(() => ({
  capture: vi.fn(),
  buttonConfig: undefined as
    | {
        createOrder: () => Promise<string>
        onApprove: (
          data: unknown,
          actions: { order: { capture: () => Promise<{ status?: string }> } },
        ) => Promise<void>
      }
    | undefined,
}))

vi.mock('@paypal/paypal-js', () => ({
  loadScript: vi.fn(async () => ({
    Buttons: (config: NonNullable<(typeof paypalHarness)['buttonConfig']>) => {
      paypalHarness.buttonConfig = config
      return { render: vi.fn(async () => undefined) }
    },
  })),
}))

const post = vi.fn()
const sign = vi.fn(async (parameters: Record<string, unknown>) => ({
  ...parameters,
  X_Public_Token: 'sig',
}))

const createPayment = () =>
  new WebPayment({
    apiClient: {
      post,
      sign,
      apiSettings: { endPoint: 'https://gw-test.keepcape.com' },
    } as never,
    account: {
      getUser: async () => ({ accessToken: 'tok' }),
    } as never,
    appConfig: {
      payment: {
        paypal: {
          clientId: 'paypal-id',
          environment: 'https://www.sandbox.paypal.com',
        },
      },
    },
  })

describe('WebPayment', () => {
  afterEach(() => {
    post.mockReset()
    sign.mockClear()
    paypalHarness.capture.mockReset()
    paypalHarness.buttonConfig = undefined
  })

  it('prepares an Alipay order, opens the execute URL, and polls until paid', async () => {
    post
      .mockResolvedValueOnce({ success: true, data: '88' })
      .mockResolvedValueOnce({ success: true, data: 1 })
    const payWindow = { location: { href: '' }, close: vi.fn() }
    const onApprove = vi.fn()
    const payment = createPayment()
    const result = await payment.purchase('alipay', '3', 'sku-1', {
      payWindow: payWindow as never,
      onApprove,
    })
    expect(result).toMatchObject({ from: 'web', type: 'redirect', orderId: '88' })
    expect(post).toHaveBeenNthCalledWith(
      1,
      '/reader/pay/prepareorder',
      { paymentPlatform: 'alipay', goodsId: '3', skuId: 'sku-1' },
      true,
    )
    expect(payWindow.location.href).toContain('/reader/pay/execute')
    expect(payWindow.location.href).toContain('orderId=88')
    await vi.waitFor(() => {
      expect(onApprove).toHaveBeenCalledWith('88')
    })
    payment.cancel()
  })

  it('returns a WeChat QR code and starts order polling', async () => {
    post
      .mockResolvedValueOnce({ success: true, data: '91' })
      .mockResolvedValueOnce({ success: true, data: { codeUrl: 'weixin://pay' } })
      .mockResolvedValueOnce({ success: true, data: 2 })
    const payment = createPayment()
    const result = await payment.purchase('wechatpay', '3', 'sku-1')
    expect(result).toMatchObject({
      from: 'web',
      type: 'qrcode',
      qrcodeUrl: 'weixin://pay',
      orderId: '91',
    })
    payment.cancel()
  })

  it('captures a PayPal order before polling, and skips polling when capture fails', async () => {
    const steps: string[] = []
    paypalHarness.capture.mockImplementation(async () => {
      steps.push('capture')
      return { status: 'COMPLETED' }
    })
    post.mockImplementation(async (url: string) => {
      steps.push(url)
      if (url === '/reader/pay/prepareorder') {
        return { success: true, data: '77' }
      }
      if (url === '/reader/pay/checkorder') {
        return { success: true, data: 1 }
      }
      return { success: false }
    })
    const onApprove = vi.fn()
    const onChecking = vi.fn(async () => {
      steps.push('checking')
    })
    const onError = vi.fn()
    const payment = createPayment()
    const result = await payment.purchase('paypal', '3', 'sku-1', {
      paypalButtonContainer: '#paypal',
      onApprove,
      onChecking,
      onError,
    })
    expect(result).toMatchObject({ from: 'web', status: 'pending', type: 'sdk', orderId: '77' })
    const config = paypalHarness.buttonConfig
    if (!config) {
      throw new Error('PayPal button was not rendered')
    }
    await config.onApprove({}, { order: { capture: paypalHarness.capture } })
    expect(steps).toEqual([
      '/reader/pay/prepareorder',
      'checking',
      'capture',
      '/reader/pay/checkorder',
    ])
    expect(onApprove).toHaveBeenCalledWith('77')
    expect(onError).not.toHaveBeenCalled()
    payment.cancel()

    steps.length = 0
    post.mockReset()
    paypalHarness.capture.mockReset()
    paypalHarness.capture.mockRejectedValue(new Error('capture failed'))
    post.mockResolvedValueOnce({ success: true, data: '78' })
    const failedApprove = vi.fn()
    const failedError = vi.fn()
    const failedPayment = createPayment()
    await failedPayment.purchase('paypal', '3', 'sku-1', {
      paypalButtonContainer: '#paypal',
      onApprove: failedApprove,
      onError: failedError,
    })
    const failedConfig = paypalHarness.buttonConfig
    if (!failedConfig) {
      throw new Error('PayPal button was not rendered')
    }
    await failedConfig.onApprove({}, { order: { capture: paypalHarness.capture } })
    expect(failedError).toHaveBeenCalledTimes(1)
    expect(failedApprove).not.toHaveBeenCalled()
    expect(post).toHaveBeenCalledTimes(1)
    expect(post).toHaveBeenCalledWith(
      '/reader/pay/prepareorder',
      { paymentPlatform: 'paypal', goodsId: '3', skuId: 'sku-1' },
      true,
    )
    failedPayment.cancel()

    post.mockReset()
    paypalHarness.capture.mockReset()
    paypalHarness.capture.mockResolvedValue({ status: 'PENDING' })
    post.mockResolvedValueOnce({ success: true, data: '79' })
    const pendingApprove = vi.fn()
    const pendingError = vi.fn()
    const pendingPayment = createPayment()
    await pendingPayment.purchase('paypal', '3', 'sku-1', {
      paypalButtonContainer: '#paypal',
      onApprove: pendingApprove,
      onError: pendingError,
    })
    const pendingConfig = paypalHarness.buttonConfig
    if (!pendingConfig) {
      throw new Error('PayPal button was not rendered')
    }
    await pendingConfig.onApprove({}, { order: { capture: paypalHarness.capture } })
    expect(pendingError).toHaveBeenCalledWith({ status: 'PENDING' })
    expect(pendingApprove).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalledWith('/reader/pay/checkorder', expect.anything(), true)
    pendingPayment.cancel()
  })
})
