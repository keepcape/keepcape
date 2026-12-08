import type {
  PaymentCatalogProduct,
  PaymentPlatformName,
  PaymentPurchaseOptions,
  PayResult,
  StoreDisplayPrice,
  StoreOfferQuote,
} from './types'

export type IPayment = {
  purchase: (
    platform: string,
    goodsId: string,
    skuId: string,
    options?: PaymentPurchaseOptions,
  ) => Promise<PayResult>
  cancel?: () => void
  restoreCompletedTransactions?: (products?: PaymentCatalogProduct[]) => Promise<boolean>
  listStorePrices?: (
    products: PaymentCatalogProduct[],
    platform?: PaymentPlatformName,
  ) => Promise<StoreDisplayPrice[]>
  quoteStoreOfferPrice?: (quote: StoreOfferQuote) => Promise<StoreDisplayPrice | null>
  isNative?: boolean
  /** True when this device can launch the platform's native checkout. */
  canNative?: (platform: string) => Promise<boolean>
  /** Alipay website checkout is opened by the host, so the page must not call window.open. */
  embedAlipayPage?: boolean
}
