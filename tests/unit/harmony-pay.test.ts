import { afterEach, describe, expect, it, vi } from 'vitest'
import { HarmonyPay } from '../../src-harmony/src/HarmonyPay'

const callHarmony = vi.fn()

vi.mock('../../src-harmony/src/HarmonyBridge', () => ({
  callHarmony: (...args: unknown[]) => callHarmony(...args),
  onHarmonyEvent: () => () => undefined,
}))

const post = vi.fn()
const sign = vi.fn(async (parameters: Record<string, unknown>) => parameters)
const httpGet = vi.fn()

const createPay = () =>
  new HarmonyPay({
    apiClient: {
      post,
      sign,
      httpClient: { get: httpGet },
      apiSettings: { endPoint: 'https://gw-test.keepcape.com' },
    } as never,
    account: {
      getUser: async () => ({ accessToken: 'tok' }),
    } as never,
    appConfig: {
      oauth: { weixin: { appId: 'wx-app' } },
    } as never,
  })

describe('HarmonyPay', () => {
  afterEach(() => {
    callHarmony.mockReset()
    post.mockReset()
    httpGet.mockReset()
  })

  it('launches Alipay with one app-mode order when the app is installed', async () => {
    callHarmony.mockImplementation(async (method: string) => {
      if (method === 'canAliPay') {
        return true
      }
      if (method === 'aliPay') {
        return { payResult: 0, resultStatus: '9000' }
      }
      return null
    })
    post
      .mockResolvedValueOnce({ success: true, data: '16' })
      .mockResolvedValue({ success: true, data: 2 })
    httpGet.mockResolvedValue({ success: true, data: 'app_id=2021&biz=1' })
    const payment = createPay()
    const result = await payment.purchase('alipay', '3', 'sku-1')
    expect(result).toMatchObject({ from: 'native', status: 'pending', orderId: '16' })
    expect(httpGet).toHaveBeenCalledTimes(1)
    expect(httpGet).toHaveBeenCalledWith(expect.stringContaining('payMode=app'))
    expect(callHarmony).toHaveBeenCalledWith('aliPay', { orderInfo: 'app_id=2021&biz=1' })
    expect(post.mock.calls.filter((call) => call[0] === '/reader/pay/execute')).toHaveLength(0)
    payment.cancel()
  })

  it('opens the Alipay website once when the app cannot be launched', async () => {
    callHarmony.mockImplementation(async (method: string) => method === 'canAliPay' ? false : null)
    post.mockResolvedValueOnce({ success: true, data: '17' }).mockResolvedValue({ success: true, data: 2 })
    const payment = createPay()
    const result = await payment.purchase('alipay', '3', 'sku-1')
    expect(result).toMatchObject({ from: 'web', type: 'redirect', orderId: '17' })
    expect(httpGet).not.toHaveBeenCalled()
    expect(callHarmony).toHaveBeenCalledWith('openOauth', {
      url: expect.stringContaining('payMode=web'),
    })
    expect(callHarmony).not.toHaveBeenCalledWith('aliPay', expect.anything())
    payment.cancel()
  })

  it('does not request a website order after the user cancels Alipay', async () => {
    callHarmony.mockImplementation(async (method: string) => {
      if (method === 'canAliPay') {
        return true
      }
      if (method === 'aliPay') {
        return { payResult: -1, resultStatus: '6001' }
      }
      return null
    })
    post.mockResolvedValueOnce({ success: true, data: '18' }).mockResolvedValue({ success: true, data: 2 })
    httpGet.mockResolvedValue({ success: true, data: 'order-info' })
    const onCancel = vi.fn()
    const payment = createPay()
    await payment.purchase('alipay', '3', 'sku-1', { onCancel })
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(httpGet).toHaveBeenCalledTimes(1)
    expect(callHarmony).not.toHaveBeenCalledWith('openOauth', expect.anything())
    payment.cancel()
  })

  it('launches WeChat with the app prepay payload', async () => {
    callHarmony.mockImplementation(async (method: string) => {
      if (method === 'canWeChatPay') {
        return true
      }
      if (method === 'weChatPay') {
        return { payResult: 0, resultStatus: '0' }
      }
      return null
    })
    post
      .mockResolvedValueOnce({ success: true, data: '19' })
      .mockResolvedValueOnce({
        success: true,
        data: {
          appId: 'wx-app',
          prepayId: 'prepay-1',
          partnerId: 'mch-1',
          nonceStr: 'nonce-1',
          timeStamp: '1700000000',
          sign: 'sign-1',
        },
      })
      .mockResolvedValue({ success: true, data: 2 })
    const payment = createPay()
    const result = await payment.purchase('wechatpay', '3', 'sku-1')
    expect(result).toMatchObject({ from: 'native', orderId: '19' })
    expect(post).toHaveBeenCalledWith(
      '/reader/pay/execute',
      { orderId: '19', payMode: 'app' },
      true,
    )
    expect(callHarmony).toHaveBeenCalledWith('weChatPay', {
      appId: 'wx-app',
      partnerId: 'mch-1',
      prepayId: 'prepay-1',
      packageValue: 'Sign=WXPay',
      nonceStr: 'nonce-1',
      timeStamp: '1700000000',
      sign: 'sign-1',
    })
    payment.cancel()
  })

  it('returns a WeChat QR code without calling the native SDK', async () => {
    callHarmony.mockImplementation(async (method: string) => method === 'canWeChatPay' ? false : null)
    post
      .mockResolvedValueOnce({ success: true, data: '20' })
      .mockResolvedValueOnce({ success: true, data: { codeUrl: 'weixin://pay/qr' } })
      .mockResolvedValue({ success: true, data: 2 })
    const payment = createPay()
    const result = await payment.purchase('wechatpay', '3', 'sku-1')
    expect(result).toEqual({
      from: 'web',
      status: 'pending',
      type: 'qrcode',
      qrcodeUrl: 'weixin://pay/qr',
      orderId: '20',
    })
    expect(post).toHaveBeenCalledWith(
      '/reader/pay/execute',
      { orderId: '20', payMode: 'web' },
      true,
    )
    expect(callHarmony).not.toHaveBeenCalledWith('weChatPay', expect.anything())
    payment.cancel()
  })

  it('does not switch a cancelled WeChat payment to a QR order', async () => {
    callHarmony.mockImplementation(async (method: string) => {
      if (method === 'canWeChatPay') {
        return true
      }
      return { payResult: -1, resultStatus: '-2' }
    })
    post
      .mockResolvedValueOnce({ success: true, data: '21' })
      .mockResolvedValueOnce({
        success: true,
        data: { prepayId: 'prepay-2', partnerId: 'mch', nonceStr: 'n', timeStamp: '1', sign: 's' },
      })
      .mockResolvedValue({ success: true, data: 2 })
    const onCancel = vi.fn()
    const payment = createPay()
    await payment.purchase('wechatpay', '3', 'sku-1', { onCancel })
    expect(onCancel).toHaveBeenCalledTimes(1)
    const executeCalls = post.mock.calls.filter((call) => call[0] === '/reader/pay/execute')
    expect(executeCalls).toHaveLength(1)
    expect(executeCalls[0][1]).toMatchObject({ payMode: 'app' })
    payment.cancel()
  })
})
