<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useCurrentUser } from '@/components/user/useCurrentUser'
import TokenPacksDialog from './TokenPacksDialog.vue'
import { resolvePlanRequestLanguage, searchVipPlans } from '@/user-center/plans/fetchPlans'
import { groupPlanSkus, resolveUserPlanTier, type PlanSku } from '@/user-center/plans/planTypes'
import { useCheckout } from '@/stores/useCheckoutStore'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const checkout = useCheckout()
const currentUser = useCurrentUser(() =>
  hasHostContext() ? getHostContext().services.userSession : undefined,
)
const skus = ref<PlanSku[]>([])
const isLoading = ref(false)
const hasLoaded = ref(false)

const tier = computed(() => resolveUserPlanTier(currentUser.value))
const tokenSkus = computed(() => groupPlanSkus(skus.value).tokens)

const load = async () => {
  if (isLoading.value) {
    return
  }
  isLoading.value = true
  try {
    if (!hasHostContext()) {
      skus.value = []
      return
    }
    const host = getHostContext()
    const catalog = await searchVipPlans(host.apiClient, resolvePlanRequestLanguage(host.device))
    skus.value = catalog.skus
    hasLoaded.value = true
  } catch {
    skus.value = []
  } finally {
    isLoading.value = false
  }
}

const canPay = computed(() =>
  hasHostContext() ? getHostContext().services.checkout.canCheckout() : false,
)

const onBuySku = (sku: PlanSku) => {
  emit('close')
  if (!hasHostContext()) {
    return
  }
  checkout.startCheckout(
    getHostContext().services.checkout,
    sku,
    skus.value,
    () => getHostContext().services.userSession.isLoggedIn(),
  )
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen && !hasLoaded.value) {
      void load()
    }
  },
  { immediate: true },
)
</script>

<template>
  <TokenPacksDialog
    :open="open"
    :skus="tokenSkus"
    :tier="tier"
    :can-pay="canPay"
    :is-loading="isLoading"
    @close="emit('close')"
    @buy="onBuySku"
  />
</template>
