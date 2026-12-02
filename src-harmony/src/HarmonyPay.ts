import { asApiResult } from '@/account'
import { WebPayment } from '@/payment/WebPayment'
import type { PaymentPlatformName, PaymentPurchaseOptions, PayResult } from '@/payment/types'
import { callHarmony, onHarmonyEvent } from './HarmonyBridge'

type HarmonySdkPayResult = {
  result?: string
  resultStatus?: string
  memo?: string
  payResult?: number
}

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
  appid?: string
  appId?: string
  codeUrl?: string
}

const textOf = (value: unknown) => (value == null ? '' : String(value))

export class HarmonyPay extends WebPayment {
  private stopPayPageWatch: (() => void) | undefined
  private payPageClosed = false

  async canNative(platform: string): Promise<boolean> {
    if (platform !== 'alipay' && platform !== 'wechatpay') {
      return false
    }
    try {
      if (platform === 'alipay') {
        return await callHarmony<boolean>('canAliPay')
      }
      const appId = this.deps.appConfig.oauth?.weixin?.appId?.trim() ?? ''
      if (!appId) {
        return false
      }
      return await callHarmony<boolean>('canWeChatPay', { appId })
    } catch {
      return false
    }
  }

  override async purchase(
    platform: string,
    goodsId: string,
    skuId: string,
    options?: PaymentPurchaseOptions,
  ): Promise<PayResult> {
    const paymentPlatform = platform as PaymentPlatformName
    if (paymentPlatform !== 'alipay' && paymentPlatform !== 'wechatpay') {
      return super.purchase(platform, goodsId, skuId, options)
    }
    this.cancel()
    this.cancelCheck = false
    const native = await this.canNative(paymentPlatform)
    const orderId = await this.prepareOrder(paymentPlatform, goodsId, skuId, options?.promotionCode)
    if (paymentPlatform === 'alipay') {
      if (native) {
        await this.loadAliPay(orderId, options)
        return { from: 'native', status: 'pending', orderId }
      }
      await this.loadAliPayPage(orderId, options)
      return { from: 'web', status: 'pending', type: 'redirect', orderId }
    }
    if (native) {
      await this.loadWechatPay(orderId, options)
      return { from: 'native', status: 'pending', orderId }
    }
    const qrcodeUrl = await this.loadWechatQr(orderId, options)
    return { from: 'web', status: 'pending', type: 'qrcode', qrcodeUrl, orderId }
  }

  private loadAliPay = async (orderId: string, options?: PaymentPurchaseOptions) => {
    const payUrl = await this.buildExecuteUrl(orderId, { payMode: 'app' })
    const result = asApiResult<string>(await this.deps.apiClient.httpClient.get(payUrl))
    if (!result?.success || result.data == null || result.data === '') {
      throw new Error(result?.description || result?.message || '支付宝支付失败')
    }
    const payResult = await callHarmony<HarmonySdkPayResult>('aliPay', {
      orderInfo: String(result.data),
    })
    await this.checkOrder(orderId, options)
    if (payResult?.payResult !== -1) {
      return
    }
    this.cancel()
    if (payResult.resultStatus === '6001') {
      await options?.onCancel?.()
      return
    }
    await options?.onError?.('支付宝支付失败')
  }

  private loadAliPayPage = async (orderId: string, options?: PaymentPurchaseOptions) => {
    const payUrl = await this.buildExecuteUrl(orderId, { payMode: 'web' })
    await callHarmony('openOauth', { url: payUrl })
    this.payPageClosed = false
    this.stopPayPageWatch?.()
    this.stopPayPageWatch = onHarmonyEvent((event) => {
      if (event !== 'browserClosed' || this.payPageClosed) {
        return
      }
      this.finishPayPage()
      this.cancel()
      void options?.onCancel?.()
    })
    const payWindow = {
      close: () => {
        this.finishPayPage()
        void callHarmony('closeOauth').catch(() => undefined)
      },
    } as Window
    void this.checkOrder(orderId, {
      ...options,
      payWindow,
      onCancel: async () => {
        if (this.payPageClosed) {
          return
        }
        this.finishPayPage()
        await options?.onCancel?.()
      },
    })
  }

  private finishPayPage = () => {
    this.payPageClosed = true
    this.stopPayPageWatch?.()
    this.stopPayPageWatch = undefined
  }

  private loadWechatPay = async (orderId: string, options?: PaymentPurchaseOptions) => {
    const result = asApiResult<WechatExecuteData>(
      await this.deps.apiClient.post('/reader/pay/execute', { orderId, payMode: 'app' }, true),
    )
    const data = result?.data
    const prepayId = textOf(data?.prepayid ?? data?.prepayId)
    if (!result?.success || !prepayId) {
      throw new Error(result?.description || result?.message || '获取微信预支付订单失败')
    }
    const configuredAppId = this.deps.appConfig.oauth?.weixin?.appId?.trim() ?? ''
    const appId = textOf(data?.appid ?? data?.appId) || configuredAppId
    const payResult = await callHarmony<HarmonySdkPayResult>('weChatPay', {
      appId,
      partnerId: textOf(data?.partnerid ?? data?.partnerId),
      prepayId,
      packageValue: 'Sign=WXPay',
      nonceStr: textOf(data?.noncestr ?? data?.nonceStr),
      timeStamp: textOf(data?.timestamp ?? data?.timeStamp),
      sign: textOf(data?.sign),
    })
    await this.checkOrder(orderId, options)
    if (payResult?.payResult !== -1) {
      return
    }
    this.cancel()
    if (payResult.resultStatus === '-2') {
      await options?.onCancel?.()
      return
    }
    await options?.onError?.('微信支付失败')
  }

  private loadWechatQr = async (orderId: string, options?: PaymentPurchaseOptions) => {
    const result = asApiResult<WechatExecuteData>(
      await this.deps.apiClient.post('/reader/pay/execute', { orderId, payMode: 'web' }, true),
    )
    const qrcodeUrl = result?.data?.codeUrl
    if (!result?.success || !qrcodeUrl) {
      throw new Error(result?.description || result?.message || 'Failed to get WeChat pay QR code')
    }
    void this.checkOrder(orderId, options)
    return qrcodeUrl
  }
}
