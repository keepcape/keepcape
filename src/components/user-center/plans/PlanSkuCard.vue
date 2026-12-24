<script setup lang="ts">
import { computed, ref } from 'vue'
import { CircleHelp } from '@lucide/vue'
import { formatFileSize } from '@foxycape/core/kernal/common/data'
import type { StoreDisplayPrice } from '@/payment/types'
import { Button } from '@/components/ui/button'
import { useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import AllFeaturesDialog from './AllFeaturesDialog.vue'
import SyncBenefitDialog from './SyncBenefitDialog.vue'
import TokenQuotaDialog from './TokenQuotaDialog.vue'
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
  skuBenefitLines,
  type PlanServiceKind,
  type PlanSku,
  type UserPlanTier,
} from '@/user-center/plans/planTypes'
import { getHostContext, hasHostContext } from '@/hostContext'
import { formatStoreMonthlyAverage } from '@/user-center/plans/storeDisplayPrices'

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
const tokenCount = computed(() => {
  const tokens = Number(props.sku.includesAITokenCount)
  return Number.isFinite(tokens) && tokens > 0 ? tokens : 0
})
const showTokenHero = computed(() => isTokenPack.value && tokenCount.value > 0)
const extraBenefits = computed(() => skuBenefitLines(props.sku))
const isMembership = computed(() => props.kind === 'basic' || props.kind === 'pro')
const showMembershipTokens = computed(() => isMembership.value)

const HIGHLIGHT_MARKER = '\u0001'

type HighlightedLabel = {
  before: string
  value: string
  after: string
}

const splitHighlightedLabel = (
  key: string,
  fallback: string,
  name: string,
  value: string,
): HighlightedLabel => {
  const text = t(key, fallback, { [name]: HIGHLIGHT_MARKER })
  const index = text.indexOf(HIGHLIGHT_MARKER)
  if (index < 0) {
    return { before: text, value: '', after: '' }
  }
  return {
    before: text.slice(0, index),
    value,
    after: text.slice(index + HIGHLIGHT_MARKER.length),
  }
}

const storageSizeLabel = computed(() => {
  const storage = Number(props.sku.storageSpaceSize)
  if (!Number.isFinite(storage) || storage <= 0) {
    return ''
  }
  return formatFileSize(storage)
})

const storageBenefit = computed(() => {
  const size = storageSizeLabel.value
  if (!size) {
    return null
  }
  return splitHighlightedLabel(
    'userCenter.plansBenefitStorage',
    'Cloud storage: {size}',
    'size',
    size,
  )
})

const tokenBenefit = computed(() =>
  splitHighlightedLabel(
    'userCenter.plansBenefitTokens',
    'AI quota: {tokens}',
    'tokens',
    tokenAmountLabel.value || '0',
  ),
)

const showBenefits = computed(
  () =>
    isMembership.value ||
    showMembershipTokens.value ||
    storageBenefit.value != null ||
    extraBenefits.value.length > 0,
)
const isAllFeaturesOpen = ref(false)
const isSyncDetailOpen = ref(false)
const isTokenQuotaOpen = ref(false)

useHistoryLayer(isAllFeaturesOpen, () => {
  isAllFeaturesOpen.value = false
})
useHistoryLayer(isSyncDetailOpen, () => {
  isSyncDetailOpen.value = false
})
useHistoryLayer(isTokenQuotaOpen, () => {
  isTokenQuotaOpen.value = false
})
const learnMoreWrap = computed(() =>
  language.value.toLowerCase().startsWith('zh') ? { open: '（', close: '）' } : { open: ' (', close: ')' },
)
const learnMoreLabel = computed(() => t('userCenter.plansBenefitSyncMore', 'Learn more'))

const stopRowClick = (event: MouseEvent) => {
  event.preventDefault()
  event.stopPropagation()
}

const onOpenAllFeatures = (event: MouseEvent) => {
  stopRowClick(event)
  isAllFeaturesOpen.value = true
}

const onOpenSync = (event: MouseEvent) => {
  stopRowClick(event)
  isSyncDetailOpen.value = true
}

const onOpenTokenQuota = (event: MouseEvent) => {
  stopRowClick(event)
  isTokenQuotaOpen.value = true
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
const requiresStorePrice = computed(() => {
  if (!hasHostContext()) {
    return false
  }
  const checkout = getHostContext().services.checkout
  return checkout.mustUseApplePay() || checkout.mustUseGooglePay()
})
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
      class="mt-3 grid grid-cols-2 items-start gap-3"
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
        <button
          type="button"
          class="mt-2 text-start text-xs text-primary underline-offset-2 hover:underline"
          data-id="user-center-plan-token-more"
          @click="onOpenTokenQuota"
        >
          {{ learnMoreLabel }}
        </button>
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
      class="mt-2 text-3xl font-semibold tracking-tight text-brand-primary"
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
      class="mt-3 flex list-disc flex-col ps-4 text-xs leading-5 text-foreground/80 [&>li]:min-h-8"
    >
      <li
        v-if="isMembership"
        data-id="user-center-plan-all-features"
      >
        <span>{{ t('userCenter.plansBenefitAllFeatures', 'Unlock all features') }}</span>
        <button
          type="button"
          class="ms-0.25 mt-[-0.15rem] inline-flex h-8 w-8 items-center justify-center rounded-md align-middle text-muted-foreground hover:bg-accent hover:text-foreground"
          data-id="user-center-plan-all-features-more"
          :aria-label="t('userCenter.plansBenefitAllFeaturesHelp', 'What\'s included')"
          @click="onOpenAllFeatures"
        >
          <CircleHelp
            class="size-3.5"
            :stroke-width="1.5"
          />
        </button>
      </li>
      <li
        v-if="isMembership"
        data-id="user-center-plan-sync-benefit"
      >
        <span>{{ t('userCenter.plansBenefitSync', 'Multi-device sync') }}</span>
        <button
          type="button"
          class="ms-0.25 mt-[-0.15rem] inline-flex h-8 w-8 items-center justify-center rounded-md align-middle text-muted-foreground hover:bg-accent hover:text-foreground"
          data-id="user-center-plan-sync-more"
          :aria-label="learnMoreLabel"
          @click="onOpenSync"
        >
          <CircleHelp
            class="size-3.5"
            :stroke-width="1.5"
          />
        </button>
      </li>
      <li v-if="storageBenefit">
        <span>{{ storageBenefit.before }}<span class="font-semibold text-foreground">{{ storageBenefit.value }}</span>{{ storageBenefit.after }}</span>
      </li>
      <li
        v-if="showMembershipTokens"
        data-id="user-center-plan-token-benefit"
      >
        <span>{{ tokenBenefit.before }}<span class="font-semibold text-foreground">{{ tokenBenefit.value }}</span>{{ tokenBenefit.after }}</span>
        <button
          type="button"
          class="mt-[-0.15rem] inline-flex h-8 items-center align-middle text-muted-foreground underline-offset-2 hover:underline"
          data-id="user-center-plan-token-more"
          @click="onOpenTokenQuota"
        >{{ learnMoreWrap.open }}{{ learnMoreLabel }}{{ learnMoreWrap.close }}</button>
      </li>
      <li
        v-for="line in extraBenefits"
        :key="line"
      >
        <span>{{ line }}</span>
      </li>
    </ul>
    <AllFeaturesDialog
      :open="isAllFeaturesOpen"
      @close="isAllFeaturesOpen = false"
    />
    <SyncBenefitDialog
      :open="isSyncDetailOpen"
      @close="isSyncDetailOpen = false"
    />
    <TokenQuotaDialog
      :open="isTokenQuotaOpen"
      :tokens="tokenCount"
      @close="isTokenQuotaOpen = false"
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
