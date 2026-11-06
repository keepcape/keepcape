export type PaymentPlatformName = 'alipay' | 'wechatpay' | 'applepay' | 'googlepay' | 'paypal'

export type PaymentBuyType = 'onetime-purchase' | 'subscription'

export type PaymentUseType = 'consumable' | 'non-consumable'

export type PaymentCatalogProduct = {
  productId: string
  buyType: PaymentBuyType
  useType: PaymentUseType
}

export type PreparedOrder = {
  orderId: string
  appleCustomCode?: string
  appleOfferId?: string
  googleOfferId?: string
  googleProductId?: string
  googleBasePlanId?: string
}

export type PaymentPurchaseOptions = {
  payWindow?: Window | null
  paypalButtonContainer?: string
  promotionCode?: string
  appleCustomCode?: string
  appleOfferId?: string
  googleOfferId?: string
  googleProductId?: string
  googleBasePlanId?: string
  currency?: string
  amount?: string | number
  displayName?: string
  productId?: string
  buyType?: PaymentBuyType
  useType?: PaymentUseType
  products?: PaymentCatalogProduct[]
  onApprove?: (orderId: string) => void | Promise<void>
  onError?: (error: unknown) => void | Promise<void>
  onCancel?: () => void | Promise<void>
  onChecking?: (orderId: string) => void | Promise<void>
}

export type PayResult = {
  status: 'pending' | 'success' | 'failed'
  from?: 'web' | 'native'
  type?: 'qrcode' | 'redirect' | 'sdk'
  qrcodeUrl?: string
  orderId?: string
}
