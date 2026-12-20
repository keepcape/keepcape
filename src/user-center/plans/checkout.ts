import type { PayResult } from '@/payment/types'
import type { CheckoutPlatform, ICheckout, CheckoutDeps } from './ICheckout'

export type { CheckoutPlatform, ICheckout, CheckoutDeps } from './ICheckout'

const KNOWN_PLATFORMS: CheckoutPlatform[] = ['alipay', 'wechatpay', 'applepay', 'googlepay', 'paypal', 'huaweipay']

const APPLE_HOST_OS = new Set(['ios', 'ipados', 'macos', 'mac', 'osx'])
const GOOGLE_PLAY_APP_ID = '15'

const isCheckoutPlatform = (value: string): value is CheckoutPlatform =>
  (KNOWN_PLATFORMS as string[]).includes(value)

export const defaultCheckoutPlatforms = (language: string): CheckoutPlatform[] => {
  const lang = language.toLowerCase()
  void lang
  // const platforms = ['alipay', 'wechatpay', 'paypal']
  const platforms = ['alipay', 'paypal']
  return platforms as CheckoutPlatform[]
}

export const isCheckoutFailed = (result: PayResult | null | undefined) => result?.status === 'failed'

export const createCheckout = (deps: CheckoutDeps): ICheckout => {
  const readHostOs = () => {
    const os = deps.device.getOS(true)
    return typeof os === 'string' ? os.toLowerCase() : ''
  }

  const isNativeHost = () => deps.device.getHostType?.() === 'native'

  const isMacHost = () => {
    const os = readHostOs()
    return os === 'macos' || os === 'mac' || os === 'osx'
  }

  const mustUseApplePay = () => {
    if (!isNativeHost() || !APPLE_HOST_OS.has(readHostOs())) {
      return false
    }
    if (!isMacHost()) {
      return true
    }
    return deps.payment?.isNative === true
  }

  const mustUseHuaweiPay = () => {
    if (!isNativeHost() || readHostOs() !== 'harmonyos') {
      return false
    }
    return deps.payment?.isNative === true
  }

  const mustUseGooglePay = () => {
    if (deps.payment?.isNative !== true || readHostOs() !== 'android') {
      return false
    }
    return String(deps.appConfig.apiSettings?.appId ?? '') === GOOGLE_PLAY_APP_ID
  }

  const readConfiguredPlatforms = (): CheckoutPlatform[] => {
    const raw = deps.appConfig.payment?.platforms
    if (!Array.isArray(raw)) {
      return []
    }
    return raw.map((item) => String(item).toLowerCase()).filter(isCheckoutPlatform)
  }

  return {
    canCheckout: () => Boolean(deps.payment),
    mustUseApplePay,
    mustUseGooglePay,
    mustUseHuaweiPay,
    listCheckoutPlatforms: (language: string) => {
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
      const rank = (item: CheckoutPlatform) => {
        if (item === 'paypal') {
          return Number.POSITIVE_INFINITY
        }
        return preferredRank.get(item) ?? preferred.length
      }
      return [...configured].sort((left, right) => rank(left) - rank(right))
    },
    checkoutSku: async (platform, goodsId, skuId, options) => {
      const payment = deps.payment
      if (!payment) {
        throw new Error('unavailable')
      }
      if (options) {
        return payment.purchase(platform, goodsId, skuId, options)
      }
      return payment.purchase(platform, goodsId, skuId)
    },
    isNativePay: () => deps.payment?.isNative === true,
    embedsAlipayPage: () => deps.payment?.embedAlipayPage === true,
    canNativePay: async (platform) => {
      if (deps.payment?.canNative) {
        try {
          return await deps.payment.canNative(platform)
        } catch {
          return false
        }
      }
      return deps.payment?.isNative === true
    },
    cancel: () => {
      deps.payment?.cancel?.()
    },
    quoteStoreOfferPrice: async (quote) => {
      const quoted = await deps.payment?.quoteStoreOfferPrice?.(quote)
      return quoted ?? null
    },
    listStorePrices: async (products, platform) => {
      const listed = await deps.payment?.listStorePrices?.(products, platform)
      return listed ?? []
    },
    getText: (key, fallback) => deps.locale.getText(key, fallback),
  }
}
