import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { applyNamed } from '@foxycape/core/kernal/i18n/applyNamed'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useHomeShellStore } from '@/stores/useHomeShellStore'
import { isLoggedIn } from '@/user'
import { getCurrentNotifier } from '../../notifier/notifierActivator'
import { canCheckout } from './checkout'
import type { PlanSku } from './planTypes'

const translate = (key: string, fallback: string) => {
  if (!hasHostContext()) {
    return applyNamed(fallback)
  }
  return getHostContext().locale.getText(key, fallback)
}

export const useCheckoutStore = defineStore('checkout', () => {
  const homeShell = useHomeShellStore()
  const pendingSku = ref<PlanSku | null>(null)
  const catalogSkus = ref<PlanSku[]>([])

  const available = computed(() => canCheckout())
  const isOpen = computed(() => pendingSku.value != null)

  const startCheckout = (sku: PlanSku, catalog?: PlanSku[]) => {
    if (!canCheckout()) {
      getCurrentNotifier().info(
        translate('userCenter.plansPaymentUnavailable', 'Purchases are not available on this platform yet'),
      )
      return
    }
    if (!sku.id || !sku.goodsId) {
      getCurrentNotifier().error(translate('userCenter.plansCheckoutFailed', 'Could not start checkout'))
      return
    }
    pendingSku.value = sku
    catalogSkus.value = catalog?.length ? catalog : [sku]
    if (!isLoggedIn()) {
      homeShell.openLogin('checkout')
      return
    }
    homeShell.openUserSection('checkout')
  }

  const closeCheckout = () => {
    pendingSku.value = null
    catalogSkus.value = []
    if (hasHostContext()) {
      getHostContext().payment?.cancel?.()
    }
    if (homeShell.userSection === 'checkout') {
      homeShell.openUserSection('plans')
    }
  }

  const completeCheckout = () => {
    pendingSku.value = null
    catalogSkus.value = []
    if (hasHostContext()) {
      getHostContext().payment?.cancel?.()
    }
    homeShell.openUserSection('account')
  }

  return {
    available,
    isOpen,
    pendingSku,
    catalogSkus,
    startCheckout,
    closeCheckout,
    completeCheckout,
  }
})

export const useCheckout = () => useCheckoutStore()
