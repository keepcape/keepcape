import { combineUrlSegments, stringifyParamters } from '@foxycape/core/kernal/common/url'
import { ApiAccessTokenKey, type IAccount } from '@/account'
import { asApiResult } from '@/api'
import type { IApiClient } from '@/api/IApiClient'
import type { AppConfigFile } from '@/config/appConfig'
import type { IPayment } from './IPayment'
import type {
  PaymentCatalogProduct,
  PaymentPlatformName,
  PaymentPurchaseOptions,
  PayResult,
  PreparedOrder,
  StoreDisplayPrice,
  StoreOfferQuote,
} from './types'

const CHECK_INTERVAL_MS = 2000

type PaypalCaptureResult = {
  status?: string
}

type PaypalOrderActions = {
  order: {
    capture: () => Promise<PaypalCaptureResult>
  }
}

type PaypalSdk = {
  Buttons: (config: {
    createOrder: () => Promise<string>
    onApprove: (data: unknown, actions: PaypalOrderActions) => Promise<void>
    onError?: (err: unknown) => void
    onCancel?: () => void
  }) => { render: (selector: string) => Promise<unknown> }
}

export type WebPaymentDeps = {
  apiClient: IApiClient
  account: IAccount
  appConfig: AppConfigFile
}

export class WebPayment implements IPayment {
  private checkTimer: ReturnType<typeof setTimeout> | undefined
  protected cancelCheck = false

  constructor(protected readonly deps: WebPaymentDeps) {}

  cancel() {
    this.cancelCheck = true
    if (this.checkTimer) {
      clearTimeout(this.checkTimer)
      this.checkTimer = undefined
    }
  }

  async restoreCompletedTransactions(_products?: PaymentCatalogProduct[]) {
    return false
  }

  async listStorePrices(_products: PaymentCatalogProduct[] = []): Promise<StoreDisplayPrice[]> {
    return []
  }

  async quoteStoreOfferPrice(_quote: StoreOfferQuote): Promise<StoreDisplayPrice | null> {
    return null
  }

  async purchase(
    platform: string,
    goodsId: string,
    skuId: string,
    options?: PaymentPurchaseOptions,
  ): Promise<PayResult> {
    try {
      this.cancel()
      this.cancelCheck = false
      const paymentPlatform = platform as PaymentPlatformName
      const orderId = await this.prepareOrder(paymentPlatform, goodsId, skuId, options?.promotionCode)
      if (paymentPlatform === 'alipay') {
        if (!options?.payWindow) {
          throw new Error('missing payWindow')
        }
        await this.executeAlipay(orderId, options)
        return { from: 'web', status: 'pending', type: 'redirect', orderId }
      }
      if (paymentPlatform === 'wechatpay') {
        const qrcodeUrl = await this.executeWechatPay(orderId, options)
        return { from: 'web', status: 'pending', type: 'qrcode', qrcodeUrl, orderId }
      }
      if (paymentPlatform === 'paypal') {
        await this.executePaypal(orderId, options)
        return { from: 'web', status: 'pending', type: 'sdk', orderId }
      }
      throw new Error(`Unsupported platform ${platform}`)
    } catch (error) {
      this.closePayWindow(options?.payWindow)
      throw error
    }
  }

  protected closePayWindow(payWindow?: Window | null) {
    payWindow?.close()
  }

  protected async prepareOrder(
    platform: PaymentPlatformName,
    goodsId: string,
    skuId: string,
    promotionCode?: string,
  ) {
    const prepared = await this.prepareCheckout(platform, goodsId, skuId, promotionCode)
    return prepared.orderId
  }

  protected async prepareCheckout(
    platform: PaymentPlatformName,
    goodsId: string,
    skuId: string,
    promotionCode?: string,
  ): Promise<PreparedOrder> {
    const body: Record<string, string> = {
      paymentPlatform: platform,
      goodsId,
      skuId,
    }
    const code = promotionCode?.trim()
    if (code) {
      body.promotionCode = code
    }
    const result = asApiResult<string | PreparedOrder>(
      await this.deps.apiClient.post('/reader/pay/prepareorder', body, true),
    )
    if (!result?.success || result.data == null || result.data === '') {
      throw new Error(result?.description || result?.message || 'Failed to prepare order')
    }
    if (typeof result.data === 'string' || typeof result.data === 'number') {
      return { orderId: String(result.data) }
    }
    const orderId = result.data.orderId
    if (orderId == null || String(orderId) === '') {
      throw new Error(result.description || result.message || 'Failed to prepare order')
    }
    return {
      orderId: String(orderId),
      appleCustomCode: result.data.appleCustomCode,
      appleOfferId: result.data.appleOfferId,
      googleOfferId: result.data.googleOfferId,
      googleProductId: result.data.googleProductId,
      googleBasePlanId: result.data.googleBasePlanId,
    }
  }

  private executeAlipay = async (orderId: string, options: PaymentPurchaseOptions) => {
    try {
      const payUrl = await this.buildExecuteUrl(orderId)
      this.checkOrder(orderId, options)
      if (options.payWindow) {
        options.payWindow.location.href = payUrl
      }
    } catch (error) {
      this.closePayWindow(options.payWindow)
      throw error
    }
  }

  private executeWechatPay = async (orderId: string, options?: PaymentPurchaseOptions) => {
    const result = asApiResult<{ codeUrl?: string }>(
      await this.deps.apiClient.post('/reader/pay/execute', { orderId }, true),
    )
    const qrcodeUrl = result?.data?.codeUrl
    if (!result?.success || !qrcodeUrl) {
      throw new Error(result?.description || result?.message || 'Failed to get WeChat pay QR code')
    }
    this.checkOrder(orderId, options)
    return qrcodeUrl
  }

  private executePaypal = async (orderId: string, options?: PaymentPurchaseOptions) => {
    const container = options?.paypalButtonContainer
    if (!container) {
      throw new Error('missing paypalButtonContainer')
    }
    const { loadScript } = await import('@paypal/paypal-js')
    const clientId = this.deps.appConfig.payment?.paypal?.clientId?.trim()
    if (!clientId) {
      throw new Error('missing paypalClientId')
    }
    const isSandbox = (this.deps.appConfig.payment?.paypal?.environment || '').toLowerCase().includes('sandbox')
    const paypal = (await loadScript({
      clientId,
      components: ['buttons'],
      enableFunding: ['venmo', 'paylater', 'card'],
      ...(isSandbox ? { buyerCountry: 'US', environment: 'sandbox' } : {}),
    })) as PaypalSdk | null
    if (!paypal?.Buttons) {
      throw new Error('PayPal SDK load failed')
    }
    await paypal
      .Buttons({
        createOrder: async () => {
          const result = asApiResult<string>(
            await this.deps.apiClient.post('/reader/pay/execute', { orderId }, true),
          )
          if (!result?.success || result.data == null || result.data === '') {
            throw new Error(result?.description || result?.message || 'Failed to create PayPal order')
          }
          return String(result.data)
        },
        onApprove: async (_data, actions) => {
          await options?.onChecking?.(orderId)
          try {
            const details = await actions.order.capture()
            if (details?.status !== 'COMPLETED') {
              await options?.onError?.(details ?? 'PayPal capture was not completed')
              return
            }
          } catch (error) {
            await options?.onError?.(error)
            return
          }
          await this.checkOrder(orderId, options)
        },
        onError: (error) => {
          void options?.onError?.(error)
        },
        onCancel: () => {
          void options?.onCancel?.()
        },
      })
      .render(container)
  }

  protected async buildExecuteUrl(orderId: string, extra?: Record<string, string>) {
    const user = await this.deps.account.getUser()
    const parameters = await this.deps.apiClient.sign({
      orderId,
      [ApiAccessTokenKey]: user?.accessToken ?? '',
      ...(extra ?? {}),
    })
    return `${combineUrlSegments(
      this.deps.apiClient.apiSettings.endPoint,
      '/reader/pay/execute',
    )}?${stringifyParamters(parameters)}`
  }

  protected async checkOrder(orderId: string, options?: PaymentPurchaseOptions) {
    if (this.checkTimer) {
      clearTimeout(this.checkTimer)
      this.checkTimer = undefined
    }
    const result = asApiResult<number>(
      await this.deps.apiClient.post('/reader/pay/checkorder', { orderId }, true),
    )
    if (result?.data === 2) {
      if (this.cancelCheck) {
        void options?.onCancel?.()
        this.closePayWindow(options?.payWindow)
        return
      }
      void options?.onChecking?.(orderId)
      this.checkTimer = setTimeout(() => {
        void this.checkOrder(orderId, options)
      }, CHECK_INTERVAL_MS)
      return
    }
    if (result?.data === 1) {
      await options?.onApprove?.(orderId)
      this.closePayWindow(options?.payWindow)
      return
    }
    void options?.onError?.(result?.description || result?.message || 'Payment failed')
    this.closePayWindow(options?.payWindow)
  }
}
