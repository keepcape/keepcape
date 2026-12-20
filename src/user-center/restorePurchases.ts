import { isLoggedIn } from '@/user'
import { useNotifier } from '../notifier/useNotifier'
import { resolvePlanRequestLanguage, searchVipPlans } from './plans/fetchPlans'
import { toIapProducts } from './plans/toIapProducts'
import type { IRestorePurchases, RestorePurchasesDeps } from './IRestorePurchases'

export type { IRestorePurchases, RestorePurchasesDeps } from './IRestorePurchases'

const isAppleIapDevice = (device: RestorePurchasesDeps['device']) => {
  const os = device.getOS(true)?.toLowerCase() ?? ''
  return os === 'ios' || os === 'macos' || os === 'mac' || os === 'osx' || os === 'ipados' || os === 'harmonyos'
}

export const createRestorePurchases = (deps: RestorePurchasesDeps): IRestorePurchases => {
  const canRestore = () =>
    isAppleIapDevice(deps.device) && Boolean(deps.payment?.restoreCompletedTransactions)

  return {
    canRestore,
    restore: async (t) => {
      if (!canRestore()) {
        return false
      }
      const restore = deps.payment?.restoreCompletedTransactions
      if (!restore) {
        return false
      }
      const notifier = useNotifier()
      try {
        const catalog = await searchVipPlans(deps.apiClient, resolvePlanRequestLanguage(deps.device))
        const success = await restore(toIapProducts(catalog.skus))
        if (success && isLoggedIn()) {
          await deps.account?.refreshUser(true).catch(() => undefined)
        }
        if (success) {
          notifier.success(t('share_purchase_restored', 'Purchases restored'))
          return true
        }
        notifier.info(t('share_no_valid_order', 'No purchases to restore'))
        return false
      } catch {
        notifier.error(t('userCenter.restorePurchaseFailed', 'Could not restore purchases'))
        return false
      }
    },
  }
}
