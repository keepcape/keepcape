import { getHostContext, hasHostContext } from '@/hostContext'
import { isLoggedIn } from '@/user'
import { getCurrentNotifier } from '../notifier/notifierActivator'
import { resolvePlanRequestLanguage, searchVipPlans } from './plans/fetchPlans'
import { toIapProducts } from './plans/toIapProducts'

const isAppleIapDevice = () => {
  if (!hasHostContext()) {
    return false
  }
  const os = getHostContext().device.getOS(true)?.toLowerCase() ?? ''
  return os === 'ios' || os === 'macos' || os === 'mac' || os === 'osx' || os === 'ipados' || os === 'harmonyos'
}

export const canRestoreApplePurchases = () =>
  isAppleIapDevice() && Boolean(getHostContext().payment?.restoreCompletedTransactions)

export const restoreApplePurchases = async (t: (key: string, fallback: string) => string) => {
  if (!canRestoreApplePurchases()) {
    return false
  }
  const host = getHostContext()
  const restore = host.payment?.restoreCompletedTransactions
  if (!restore) {
    return false
  }
  const notifier = getCurrentNotifier()
  try {
    const catalog = await searchVipPlans(host.apiClient, resolvePlanRequestLanguage())
    const success = await restore(toIapProducts(catalog.skus))
    if (success && isLoggedIn()) {
      await host.account.refreshUser(true).catch(() => undefined)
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
}
