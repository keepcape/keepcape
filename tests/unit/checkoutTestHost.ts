import { setHostContext } from '@/hostContext'
import { createCheckout } from '@/user-center/plans/checkout'
import { createRestorePurchases } from '@/user-center/restorePurchases'
import type { ICheckout } from '@/user-center/plans/ICheckout'

export const attachCheckoutHost = (host: Record<string, unknown> = {}) => {
  const payment = host.payment as { isNative?: boolean } | undefined
  const device = (host.device as { getOS?: (preferRaw?: boolean) => string; getHostType?: () => string; getLanguage?: () => string }) ?? {
    getOS: () => 'windows',
    getHostType: () => (payment?.isNative === true ? 'native' : 'web'),
    getLanguage: () => 'en-US',
  }
  const locale = (host.locale as { getText: (key: string, fallback: string) => string; onLanguageChange?: (listener: () => void) => () => void }) ?? {
    getText: (_key: string, fallback: string) => fallback,
    onLanguageChange: () => () => undefined,
  }
  const checkout = createCheckout({
    device: {
      getOS: (preferRaw) => device.getOS?.(preferRaw) ?? 'windows',
      getHostType: () => device.getHostType?.() ?? (payment?.isNative === true ? 'native' : 'web'),
    },
    payment: host.payment as never,
    appConfig: (host.appConfig as never) ?? {},
    locale,
  })
  const restorePurchases = createRestorePurchases({
    device: {
      getOS: (preferRaw) => device.getOS?.(preferRaw) ?? 'windows',
      getLanguage: () => device.getLanguage?.() ?? 'en-US',
    },
    payment: host.payment as never,
    apiClient: (host.apiClient as never) ?? { get: async () => ({ success: true, data: { itemList: [] } }) },
    account: host.account as never,
    isLoggedIn: () => false,
  })
  const next = {
    ...host,
    device,
    locale,
    services: {
      ...((host.services as object) ?? {}),
      checkout,
      restorePurchases,
    },
  }
  setHostContext(next as never)
  return checkout
}

export const checkoutFrom = (overrides: Record<string, unknown> = {}): ICheckout =>
  attachCheckoutHost(overrides)
