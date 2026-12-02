import { getHostContext, hasHostContext } from '@/hostContext'
import type { PaymentPurchaseOptions } from '@/payment/types'

export type CheckoutPlatform = 'alipay' | 'wechatpay' | 'applepay' | 'googlepay' | 'paypal' | 'huaweipay'

const KNOWN_PLATFORMS: CheckoutPlatform[] = ['alipay', 'wechatpay', 'applepay', 'googlepay', 'paypal', 'huaweipay']

const APPLE_HOST_OS = new Set(['ios', 'ipados', 'macos', 'mac', 'osx'])
const GOOGLE_PLAY_APP_ID = '15'

const isCheckoutPlatform = (value: string): value is CheckoutPlatform =>
  (KNOWN_PLATFORMS as string[]).includes(value)

const readHostOs = () => {
  if (!hasHostContext()) {
    return ''
  }
  const os = getHostContext().device?.getOS(true)
  return typeof os === 'string' ? os.toLowerCase() : ''
}

const isNativeHost = () => {
  if (!hasHostContext()) {
    return false
  }
  return getHostContext().device?.getHostType?.() === 'native'
}

const isMacHost = () => {
  const os = readHostOs()
  return os === 'macos' || os === 'mac' || os === 'osx'
}

export const mustUseApplePay = () => {
  if (!isNativeHost() || !APPLE_HOST_OS.has(readHostOs())) {
    return false
  }
  if (!isMacHost()) {
    return true
  }
  return hasHostContext() && getHostContext().payment?.isNative === true
}

export const mustUseHuaweiPay = () => {
  if (!isNativeHost() || readHostOs() !== 'harmonyos') {
    return false
  }
  return hasHostContext() && getHostContext().payment?.isNative === true
}

export const mustUseGooglePay = () => {
  if (!hasHostContext()) {
    return false
  }
  const host = getHostContext()
  if (host.payment?.isNative !== true || readHostOs() !== 'android') {
    return false
  }
  return String(host.appConfig?.apiSettings?.appId ?? '') === GOOGLE_PLAY_APP_ID
}

export const canCheckout = () => hasHostContext() && Boolean(getHostContext().payment)

export const defaultCheckoutPlatforms = (language: string): CheckoutPlatform[] => {
  const lang = language.toLowerCase()
  // const platforms = ['alipay', 'wechatpay', 'paypal']
  const platforms = ['alipay', 'paypal']
  return platforms as CheckoutPlatform[]
}

const readConfiguredPlatforms = (): CheckoutPlatform[] => {
  if (!hasHostContext()) {
    return []
  }
  const raw = getHostContext().appConfig?.payment?.platforms
  if (!Array.isArray(raw)) {
    return []
  }
  return raw.map((item) => String(item).toLowerCase()).filter(isCheckoutPlatform)
}

export const listCheckoutPlatforms = (language: string): CheckoutPlatform[] => {
  if (mustUseApplePay()) {
    return ['applepay']
  }
  if (mustUseGooglePay()) {
    return ['googlepay']
  }
  if (mustUseHuaweiPay()) {
    return ['huaweipay']
  }
  const preferred = defaultCheckoutPlatforms(language)
  const configured = readConfiguredPlatforms()
  if (!configured.length) {
    return preferred
  }
  const preferredRank = new Map(preferred.map((item, index) => [item, index]))
  return [...configured].sort((left, right) => {
    const leftRank = preferredRank.get(left) ?? preferred.length
    const rightRank = preferredRank.get(right) ?? preferred.length
    return leftRank - rightRank
  })
}

export const checkoutSku = async (
  platform: CheckoutPlatform,
  goodsId: string,
  skuId: string,
  options?: PaymentPurchaseOptions,
) => {
  if (!hasHostContext()) {
    throw new Error('unavailable')
  }
  const payment = getHostContext().payment
  if (!payment) {
    throw new Error('unavailable')
  }
  if (options) {
    return payment.purchase(platform, goodsId, skuId, options)
  }
  return payment.purchase(platform, goodsId, skuId)
}

export const isCheckoutFailed = (result: unknown) => {
  if (!result || typeof result !== 'object') {
    return false
  }
  return (result as { status?: string }).status === 'failed'
}
