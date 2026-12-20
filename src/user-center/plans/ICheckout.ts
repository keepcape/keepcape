import type { IDevice, ILocale } from '@foxycape/core/kernal'
import type { AppConfigFile } from '@/config/appConfig'
import type { IPayment } from '@/payment/IPayment'
import type {
  PaymentCatalogProduct,
  PaymentPlatformName,
  PaymentPurchaseOptions,
  PayResult,
  StoreDisplayPrice,
  StoreOfferQuote,
} from '@/payment/types'

export type CheckoutPlatform = 'alipay' | 'wechatpay' | 'applepay' | 'googlepay' | 'paypal' | 'huaweipay'

export type CheckoutDeps = {
  device: Pick<IDevice, 'getOS' | 'getHostType'>
  payment?: IPayment
  appConfig: AppConfigFile
  locale: Pick<ILocale, 'getText'>
}

export interface ICheckout {
  canCheckout: () => boolean
  mustUseApplePay: () => boolean
  mustUseGooglePay: () => boolean
  mustUseHuaweiPay: () => boolean
  listCheckoutPlatforms: (language: string) => CheckoutPlatform[]
  checkoutSku: (
    platform: CheckoutPlatform,
    goodsId: string,
    skuId: string,
    options?: PaymentPurchaseOptions,
  ) => Promise<PayResult>
  isNativePay: () => boolean
  embedsAlipayPage: () => boolean
  canNativePay: (platform: CheckoutPlatform) => Promise<boolean>
  cancel: () => void
  quoteStoreOfferPrice: (quote: StoreOfferQuote) => Promise<StoreDisplayPrice | null>
  listStorePrices: (
    products: PaymentCatalogProduct[],
    platform?: PaymentPlatformName,
  ) => Promise<StoreDisplayPrice[]>
  getText: (key: string, fallback: string) => string
}
