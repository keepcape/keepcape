<script setup lang="ts">
import { computed, ref } from 'vue'
import type { StoreDisplayPrice } from '@/payment/types'
import { Button } from '@/components/ui/button'
import { useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import SyncBenefitDialog from './SyncBenefitDialog.vue'
import {
  formatSkuMarketPrice,
  formatSkuMonthlyAveragePrice,
  formatSkuPrice,
  resolveSkuAction,
  resolveSkuBuyKind,
  resolveSkuPeriodLabel,
  resolveSkuTokenAmount,
  shouldShowSkuMarketPrice,
  shouldShowSkuMonthlyAverage,
  skuDisplayBenefitLines,
  type PlanServiceKind,
  type PlanSku,
  type UserPlanTier,
} from './planTypes'
import { mustUseApplePay, mustUseGooglePay } from './checkout'
import { formatStoreMonthlyAverage } from './storeDisplayPrices'

const props = defineProps<{
  sku: PlanSku
  kind: PlanServiceKind
  tier: UserPlanTier
  canPay: boolean
  recommended?: boolean
  storePrice?: StoreDisplayPrice
}>()

const emit = defineEmits<{
  buy: [sku: PlanSku]
}>()

const { t, language } = useLocale()
const action = computed(() => resolveSkuAction(props.kind, props.tier, props.sku))
const isTokenPack = computed(() => props.kind === 'token')
const tokenAmountLabel = computed(() => resolveSkuTokenAmount(props.sku))
const showTokenHero = computed(() => isTokenPack.value && Boolean(tokenAmountLabel.value))
const benefits = computed(() =>
  skuDisplayBenefitLines(props.sku, t, { omitTokens: showTokenHero.value }),
)
const isMembership = computed(() => props.kind === 'basic' || props.kind === 'pro')
const showBenefits = computed(() => isMembership.value || benefits.value.length > 0)
const isSyncDetailOpen = ref(false)

useHistoryLayer(isSyncDetailOpen, () => {
  isSyncDetailOpen.value = false
})
const learnMoreWrap = computed(() =>
  language.value.toLowerCase().startsWith('zh') ? { open: '（', close: '）' } : { open: ' (', close: ')' },
)

const onLearnMore = (event: MouseEvent) => {
  event.preventDefault()
  event.stopPropagation()
  isSyncDetailOpen.value = true
}

const title = computed(() => {
  if (props.sku.title?.trim()) {
    return props.sku.title.trim()
  }
  if (props.kind === 'pro') {
    return t('userCenter.planPro', 'Pro')
  }
  if (props.kind === 'token') {
    return t('userCenter.planTokenPack', 'Token pack')
  }
  return t('userCenter.planBasic', 'Basic')
})

const periodLabel = computed(() => {
  const resolved = resolveSkuPeriodLabel(props.sku, props.kind)
  if (!resolved.key) {
    return resolved.fallback
  }
  return t(resolved.key, resolved.fallback)
})

const hasStorePrice = computed(() => Boolean(props.storePrice?.formattedPrice?.trim()))
const requiresStorePrice = computed(() => mustUseApplePay() || mustUseGooglePay())
const isStorePriceMissing = computed(() => requiresStorePrice.value && !hasStorePrice.value)
const priceLabel = computed(() => {
  if (hasStorePrice.value) {
    return props.storePrice!.formattedPrice.trim()
  }
  if (requiresStorePrice.value) {
    return ''
  }
  return formatSkuPrice(props.sku)
})

const monthlyAverageLabel = computed(() => {
  if (!shouldShowSkuMonthlyAverage(props.sku, props.kind) || isStorePriceMissing.value) {
    return ''
  }
  const price = hasStorePrice.value
    ? formatStoreMonthlyAverage(props.sku, props.storePrice!, language.value)
    : formatSkuMonthlyAveragePrice(props.sku)
  if (!price) {
    return ''
  }
  return t('userCenter.plansAveragePerMonth', 'Avg. {price}/month', { price: `\u2066${price}\u2069` })
})

const marketPriceLabel = computed(() => {
  if (requiresStorePrice.value || hasStorePrice.value || !shouldShowSkuMarketPrice(props.sku)) {
    return ''
  }
  return formatSkuMarketPrice(props.sku)
})

const buttonLabel = computed(() => {
  if (isStorePriceMissing.value) {
    return t('userCenter.plansPriceUnavailable', 'Price unavailable')
  }
  if (!props.canPay) {
    return t('userCenter.plansPaymentUnavailable', 'Purchases are not available on this platform yet')
  }
  if (action.value === 'current') {
    return t('userCenter.plansCurrentSku', 'Current plan')
  }
  if (action.value === 'included') {
    return t('userCenter.plansIncluded', 'Included')
  }
  if (resolveSkuBuyKind(props.sku) === 'subscribe') {
    return t('userCenter.plansSubscribe', 'Subscribe')
  }
  return t('userCenter.plansBuy', 'Buy')
})

const isDisabled = computed(
  () =>
    isStorePriceMissing.value ||
    !props.canPay ||
    action.value === 'current' ||
    action.value === 'included',
)

const badgeLabel = computed(() => props.sku.badge?.trim() || '')
</script>

<template>
  <article
    class="flex h-full min-h-0 flex-col rounded-xl border px-3 py-3"
    :class="recommended ? 'border-primary/40' : ''"
    :data-id="`user-center-plan-sku-${kind}`"
  >
    <div class="flex items-start justify-between gap-2">
      <h3 class="min-w-0 text-sm font-medium">
        {{ title }}
      </h3>
      <span
        v-if="badgeLabel"
        class="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-xs leading-4 text-primary"
        data-id="user-center-plan-sku-badge"
      >
        {{ badgeLabel }}
      </span>
    </div>
    <div
      v-if="showTokenHero"
      class="mt-3 grid grid-cols-2 items-end gap-3"
      data-id="user-center-plan-sku-token-hero"
    >
      <div class="min-w-0">
        <p
          class="text-2xl font-semibold tracking-tight tabular-nums"
          data-id="user-center-plan-sku-token-amount"
        >
          <span dir="ltr">{{ tokenAmountLabel }}</span>
        </p>
        <p class="mt-0.5 text-xs text-muted-foreground">
          {{ t('userCenter.plansTokenAmountLabel', 'Tokens') }}
        </p>
      </div>
      <div class="min-w-0 text-end">
        <p
          class="text-2xl font-semibold tracking-tight"
          data-id="user-center-plan-sku-token-price"
        >
          <span
            v-if="priceLabel"
            dir="ltr"
          >{{ priceLabel }}</span>
          <span
            v-else
            class="text-sm font-normal text-muted-foreground"
          >{{ t('userCenter.plansPriceUnavailable', 'Price unavailable') }}</span>
        </p>
        <p
          v-if="priceLabel"
          class="mt-0.5 text-xs text-muted-foreground"
        >
          /{{ periodLabel }}
        </p>
      </div>
    </div>
    <p
      v-else
      class="mt-2 text-2xl font-semibold tracking-tight"
    >
      <span
        v-if="priceLabel"
        dir="ltr"
      >
        {{ priceLabel }}
        <span class="text-xs font-normal text-muted-foreground">/{{ periodLabel }}</span>
        <span
          v-if="marketPriceLabel"
          class="ms-2 text-sm font-normal text-muted-foreground line-through"
          data-id="user-center-plan-sku-market-price"
        >
          {{ marketPriceLabel }}
        </span>
      </span>
      <span
        v-else
        class="text-sm font-normal text-muted-foreground"
      >{{ t('userCenter.plansPriceUnavailable', 'Price unavailable') }}</span>
    </p>
    <p
      v-if="monthlyAverageLabel"
      class="mt-0.5 text-xs text-muted-foreground"
      data-id="user-center-plan-sku-monthly-average"
    >
      {{ monthlyAverageLabel }}
    </p>
    <ul
      v-if="showBenefits"
      class="mt-3 flex list-disc flex-col gap-1.5 ps-4 text-xs leading-5 text-muted-foreground"
    >
      <li
        v-if="isMembership"
        data-id="user-center-plan-sync-benefit"
      >
        {{ t('userCenter.plansBenefitSync', 'Multi-device sync') }}{{ learnMoreWrap.open }}<button
          type="button"
          class="text-primary underline-offset-2 hover:underline"
          data-id="user-center-plan-sync-more"
          @click="onLearnMore"
        >{{ t('userCenter.plansBenefitSyncMore', 'Learn more') }}</button>{{ learnMoreWrap.close }}
      </li>
      <li
        v-for="line in benefits"
        :key="line"
      >
        {{ line }}
      </li>
    </ul>
    <SyncBenefitDialog
      :open="isSyncDetailOpen"
      @close="isSyncDetailOpen = false"
    />
    <div class="mt-auto w-full pt-4">
      <Button
        type="button"
        class="w-full"
        :variant="recommended && !isDisabled ? 'default' : 'outline'"
        :disabled="isDisabled"
        :data-id="`user-center-plan-buy-${kind}`"
        @click="emit('buy', sku)"
      >
        {{ buttonLabel }}
      </Button>
    </div>
  </article>
</template>
