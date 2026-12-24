<script setup lang="ts">
import { LoaderCircle, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useLocale } from '@/i18n'
import { SMALL_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import PlanSkuCard from './PlanSkuCard.vue'
import { storeDisplayPrices } from './storeDisplayPrices'
import type { PlanSku, UserPlanTier } from '@/user-center/plans/planTypes'

withDefaults(
  defineProps<{
    open?: boolean
    skus: PlanSku[]
    tier: UserPlanTier
    canPay: boolean
    isLoading?: boolean
  }>(),
  { open: true, isLoading: false },
)

const emit = defineEmits<{
  close: []
  buy: [sku: PlanSku]
}>()

const { t } = useLocale()
const storePriceFor = (planId?: string) => {
  const id = planId?.trim()
  return id ? storeDisplayPrices.value[id] : undefined
}
</script>

<template>
  <AppModal
    :open="open"
    overlay-id="user-center-plans-tokens"
    panel-class="flex max-h-full w-[min(520px,100%)] flex-col"
    @close="emit('close')"
  >
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        class="absolute end-2 top-2"
        data-id="user-center-plans-tokens-close"
        @click="emit('close')"
      >
        <X class="size-4" />
      </Button>
      <h3 class="mb-1 shrink-0 pe-8 text-sm font-medium">
        {{ t('userCenter.plansTokenPacks', 'Token packs') }}
      </h3>
      <p class="mb-4 shrink-0 text-xs text-muted-foreground">
        {{
          t(
            'userCenter.plansTokenHint',
            'A one-time purchase.',
          )
        }}
      </p>
      <div
        class="min-h-0 flex-1 overflow-y-auto"
        :class="SMALL_SCROLLBAR_CLASS"
      >
        <div
          v-if="isLoading"
          class="flex min-h-24 items-center justify-center text-sm text-muted-foreground"
          data-id="user-center-plans-tokens-loading"
        >
          <LoaderCircle class="size-4 animate-spin" />
          <span class="ms-2">{{ t('userCenter.plansLoading', 'Loading…') }}</span>
        </div>
        <div
          v-else-if="skus.length"
          class="grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          <PlanSkuCard
            v-for="sku in skus"
            :key="sku.id || sku.title"
            :sku="sku"
            kind="token"
            :tier="tier"
            :can-pay="canPay"
            :store-price="storePriceFor(sku.planId)"
            @buy="emit('buy', $event)"
          />
        </div>
        <p
          v-else
          class="text-sm text-muted-foreground"
          data-id="user-center-plans-tokens-empty"
        >
          {{ t('userCenter.plansTokenEmpty', 'No token packs are available right now.') }}
        </p>
      </div>
  </AppModal>
</template>
