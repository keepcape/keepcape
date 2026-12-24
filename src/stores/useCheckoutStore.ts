import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useHomeShellStore } from '@/stores/useHomeShellStore'
import { useNotifier } from '@/notifier/useNotifier'
import type { ICheckout } from '@/user-center/plans/ICheckout'
import type { PlanSku } from '@/user-center/plans/planTypes'

export const useCheckoutStore = defineStore('checkout', () => {
  const homeShell = useHomeShellStore()
  const pendingSku = ref<PlanSku | null>(null)
  const catalogSkus = ref<PlanSku[]>([])

  const isOpen = computed(() => pendingSku.value != null)

  const startCheckout = (service: ICheckout, sku: PlanSku, catalog: PlanSku[] | undefined, isLoggedIn: () => boolean) => {
    if (!service.canCheckout()) {
      useNotifier().info(
        service.getText('userCenter.plansPaymentUnavailable', 'Purchases are not available on this platform yet'),
      )
      return
    }
    if (!sku.id || !sku.goodsId) {
      useNotifier().error(service.getText('userCenter.plansCheckoutFailed', 'Could not start checkout'))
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

  const closeCheckout = (service?: ICheckout) => {
    pendingSku.value = null
    catalogSkus.value = []
    service?.cancel()
    if (homeShell.userSection === 'checkout') {
      homeShell.openUserSection('plans')
    }
  }

  const completeCheckout = (service?: ICheckout) => {
    pendingSku.value = null
    catalogSkus.value = []
    service?.cancel()
    homeShell.openUserSection('account')
  }

  return {
    isOpen,
    pendingSku,
    catalogSkus,
    startCheckout,
    closeCheckout,
    completeCheckout,
  }
})

export const useCheckout = () => useCheckoutStore()
