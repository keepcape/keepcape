<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { getHostContext, hasHostContext } from '@/hostContext'
import { currentUser } from '@/user'
import TokenPacksDialog from './TokenPacksDialog.vue'
import { resolvePlanRequestLanguage, searchVipPlans } from './fetchPlans'
import { groupPlanSkus, resolveUserPlanTier, type PlanSku } from './planTypes'
import { useCheckout } from './useCheckout'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const checkout = useCheckout()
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
    const catalog = await searchVipPlans(getHostContext().apiClient, resolvePlanRequestLanguage())
    skus.value = catalog.skus
    hasLoaded.value = true
  } catch {
    skus.value = []
  } finally {
    isLoading.value = false
  }
}

const onBuySku = (sku: PlanSku) => {
  emit('close')
  checkout.startCheckout(sku, skus.value)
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
    :can-pay="checkout.available"
    :is-loading="isLoading"
    @close="emit('close')"
    @buy="onBuySku"
  />
</template>
