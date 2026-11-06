<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { ExternalLink, LoaderCircle } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useAdaptiveChrome, useHistoryLayer } from '@/composables'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { useHomeShellStore } from '@/stores'
import { currentUser } from '@/user'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { resolvePlanRequestLanguage, searchVipPlans } from './fetchPlans'
import { loadStoreDisplayPrices, storeDisplayPrices } from './storeDisplayPrices'
import PlanSkuCard from './PlanSkuCard.vue'
import PlanStatusCard from './PlanStatusCard.vue'
import TokenPacksDialog from './TokenPacksDialog.vue'
import { useCheckout } from './useCheckout'
import { getAppNotifier } from '@/notifier/getAppNotifier'
import { legalDocHrefs } from '../legalDocHrefs'
import { canRestoreApplePurchases, restoreApplePurchases } from '../restorePurchases'
import { redeemCoupon } from './redeemCoupon'
import {
  groupMembershipSkusByPeriod,
  groupPlanSkus,
  listAvailableBillingPeriods,
  listMembershipSkus,
  resolveServiceKind,
  resolveUserPlanTier,
  shouldUsePeriodTabs,
  type PlanBillingPeriod,
  type PlanSku,
} from './planTypes'

const { t, language } = useLocale()
const { isCoarsePointer } = useAdaptiveChrome()
const legalHrefs = computed(() => legalDocHrefs(language.value))

const onOpenLegalDoc = (href: string) => {
  if (!hasHostContext()) {
    window.open(href, '_blank', 'noopener,noreferrer')
    return
  }
  void getHostContext().urlOpener.openUrl(href)
}
const homeShell = useHomeShellStore()
const checkout = useCheckout()
const skus = ref<PlanSku[]>([])
const isLoading = ref(true)
const hasError = ref(false)
const isTokenPacksOpen = ref(false)
const isRestoringPurchases = ref(false)
const isRedeemOpen = ref(false)
const isRedeeming = ref(false)
const redeemCode = ref('')
const redeemError = ref('')
const redeemInputRef = ref<HTMLInputElement>()

useHistoryLayer(isTokenPacksOpen, () => {
  isTokenPacksOpen.value = false
})
const canRestorePurchases = computed(() => canRestoreApplePurchases())
const selectedPeriod = ref<PlanBillingPeriod | null>(null)

const tier = computed(() => resolveUserPlanTier(currentUser.value))
const grouped = computed(() => groupPlanSkus(skus.value))
const membershipSkus = computed(() => listMembershipSkus(skus.value))
const tokenSkus = computed(() => grouped.value.tokens)
const hasCatalog = computed(() => membershipSkus.value.length > 0)
const usePeriodTabs = computed(() => shouldUsePeriodTabs(skus.value))
const periodGroups = computed(() => groupMembershipSkusByPeriod(skus.value))
const visiblePeriods = computed(() => listAvailableBillingPeriods(skus.value))
const activePeriod = computed<PlanBillingPeriod>(() => {
  const selected = selectedPeriod.value
  if (selected && periodGroups.value[selected].length) {
    return selected
  }
  return visiblePeriods.value[0] ?? 'month'
})
const visibleSkus = computed(() =>
  usePeriodTabs.value ? periodGroups.value[activePeriod.value] : membershipSkus.value,
)
const storePriceFor = (planId?: string) => {
  const id = planId?.trim()
  return id ? storeDisplayPrices.value[id] : undefined
}

const periodTabLabel = (period: PlanBillingPeriod) => {
  if (period === 'quarter') {
    return t('userCenter.plansQuarterly', 'Quarterly')
  }
  if (period === 'year') {
    return t('userCenter.plansYearly', 'Yearly')
  }
  return t('userCenter.plansMonthly', 'Monthly')
}

const load = async () => {
  isLoading.value = true
  hasError.value = false
  try {
    if (!hasHostContext()) {
      skus.value = []
      return
    }
    const catalog = await searchVipPlans(getHostContext().apiClient, resolvePlanRequestLanguage())
    skus.value = catalog.skus
    await loadStoreDisplayPrices(catalog.skus)
  } catch {
    hasError.value = true
    skus.value = []
  } finally {
    isLoading.value = false
  }
}

const openTokenPacks = () => {
  isTokenPacksOpen.value = true
}

const onBuySku = (sku: PlanSku) => {
  isTokenPacksOpen.value = false
  checkout.startCheckout(sku, skus.value)
}

const onRestorePurchases = async () => {
  if (isRestoringPurchases.value) {
    return
  }
  isRestoringPurchases.value = true
  try {
    await restoreApplePurchases(t)
  } finally {
    isRestoringPurchases.value = false
  }
}

const onToggleRedeem = async () => {
  isRedeemOpen.value = !isRedeemOpen.value
  redeemError.value = ''
  if (!isRedeemOpen.value) {
    return
  }
  await nextTick()
  redeemInputRef.value?.focus()
}

const redeemErrorText = (message: string) => {
  if (message === 'coupon_used') {
    return t('userCenter.plansRedeemUsed', 'This redeem code has already been used')
  }
  if (message === 'coupon_expired') {
    return t('userCenter.plansRedeemExpired', 'This redeem code has expired')
  }
  if (message === 'coupon_invalid') {
    return t('userCenter.plansRedeemInvalid', 'This redeem code is not valid')
  }
  return t('userCenter.plansRedeemFailed', 'Could not redeem this code. Try again later.')
}

const onRedeem = async () => {
  const code = redeemCode.value.trim()
  if (!code) {
    redeemError.value = t('userCenter.plansRedeemRequired', 'Enter a redeem code')
    return
  }
  if (isRedeeming.value || !hasHostContext()) {
    redeemError.value = redeemErrorText('coupon_invalid')
    return
  }
  isRedeeming.value = true
  redeemError.value = ''
  try {
    await redeemCoupon(getHostContext().apiClient, code)
    await getHostContext().account.refreshUser(true).catch(() => undefined)
    redeemCode.value = ''
    isRedeemOpen.value = false
    getAppNotifier().success(t('userCenter.plansRedeemSuccess', 'Redeemed'))
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    redeemError.value = redeemErrorText(message)
  } finally {
    isRedeeming.value = false
  }
}

onMounted(async () => {
  const openTokens = homeShell.consumePlansAnchor() === 'tokens'
  await load()
  if (openTokens) {
    isTokenPacksOpen.value = true
  }
})
</script>

<template>
  <div
    class="relative min-h-0 flex-1 overflow-y-auto px-4 py-4"
    :class="THIN_SCROLLBAR_CLASS"
    data-id="user-center-plans-page"
  >
    <div class="mx-auto flex w-full max-w-xl flex-col gap-4">
      <PlanStatusCard @buy-tokens="openTokenPacks" />

      <section data-id="user-center-plans-redeem">
        <button
          type="button"
          class="px-1 text-start text-sm text-muted-foreground hover:text-foreground"
          :class="isCoarsePointer ? 'min-h-11' : ''"
          data-id="user-center-plans-redeem-toggle"
          :aria-expanded="isRedeemOpen"
          @click="onToggleRedeem"
        >
          {{ t('userCenter.plansRedeemCode', 'Redeem code') }}
        </button>
        <form
          v-if="isRedeemOpen"
          class="mt-2 flex flex-col gap-2"
          data-id="user-center-plans-redeem-form"
          @submit.prevent="onRedeem"
        >
          <div class="flex items-center gap-2">
            <input
              ref="redeemInputRef"
              v-model="redeemCode"
              type="text"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck="false"
              class="h-11 min-w-0 flex-1 rounded-md border bg-background px-3 text-base md:h-9 md:text-sm"
              :placeholder="t('userCenter.plansRedeemPlaceholder', 'Enter a redeem code')"
              data-id="user-center-plans-redeem-input"
            >
            <Button
              type="submit"
              class="h-11 shrink-0 md:h-9"
              :disabled="isRedeeming"
              data-id="user-center-plans-redeem-submit"
            >
              <LoaderCircle
                v-if="isRedeeming"
                class="size-4 animate-spin"
              />
              {{ t('userCenter.plansRedeemSubmit', 'Redeem') }}
            </Button>
          </div>
          <p
            v-if="redeemError"
            class="px-1 text-sm text-destructive"
            data-id="user-center-plans-redeem-error"
          >
            {{ redeemError }}
          </p>
        </form>
      </section>

      <section data-id="user-center-plans-subscriptions">
        <h3 class="px-1 text-xs font-medium text-muted-foreground">
          {{ t('userCenter.plansSubscriptions', 'Membership') }}
        </h3>
        <div
          v-if="isLoading"
          class="mt-3 flex min-h-24 items-center justify-center text-sm text-muted-foreground"
          data-id="user-center-plans-loading"
        >
          <LoaderCircle class="size-4 animate-spin" />
          <span class="ms-2">{{ t('userCenter.plansLoading', 'Loading…') }}</span>
        </div>
        <p
          v-else-if="hasError"
          class="mt-3 px-1 text-sm text-muted-foreground"
          data-id="user-center-plans-error"
        >
          {{ t('userCenter.plansFailed', 'Could not load plans.') }}
        </p>
        <p
          v-else-if="!hasCatalog"
          class="mt-3 px-1 text-sm text-muted-foreground"
          data-id="user-center-plans-empty"
        >
          {{ t('userCenter.plansEmpty', 'No plans are available right now.') }}
        </p>
        <template v-else>
          <div
            v-if="usePeriodTabs"
            class="mt-3 flex rounded-lg bg-muted p-2 gap-2"
            data-id="user-center-plans-period-tabs"
            role="tablist"
          >
            <button
              v-for="period in visiblePeriods"
              :key="period"
              type="button"
              role="tab"
              class="relative flex-1 rounded-md px-2 py-2 text-sm hover:bg-background hover:text-foreground"
              :class="activePeriod === period ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'"
              :data-id="`user-center-plans-period-${period}`"
              :aria-selected="activePeriod === period"
              @click="selectedPeriod = period"
            >
              {{ periodTabLabel(period) }}
              <span
                v-if="period === 'year'"
                class="absolute -end-1 -top-1.5 rounded-full bg-primary px-1.5 py-0.5 text-[10px] leading-3 text-primary-foreground"
                data-id="user-center-plans-period-year-off"
              >
                {{ t('userCenter.plansYearlyOff', '20% off') }}
              </span>
            </button>
          </div>
          <div class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <PlanSkuCard
              v-for="sku in visibleSkus"
              :key="sku.id || sku.title"
              :sku="sku"
              :kind="resolveServiceKind(sku)"
              :tier="tier"
              :can-pay="checkout.available"
              :store-price="storePriceFor(sku.planId)"
              :recommended="resolveServiceKind(sku) === 'pro'"
              @buy="onBuySku"
            />
          </div>
        </template>
      </section>

      <button
        v-if="canRestorePurchases"
        type="button"
        class="mt-1 inline-flex items-center gap-1 self-start px-1 text-sm text-muted-foreground hover:text-foreground disabled:opacity-50"
        :disabled="isRestoringPurchases"
        data-id="user-center-plans-restore-purchase"
        @click="onRestorePurchases"
      >
        <LoaderCircle
          v-if="isRestoringPurchases"
          class="size-4 animate-spin"
        />
        {{ t('share_restore_purchases', 'Restore purchases') }}
      </button>

      <footer class="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1 pb-2 text-xs">
        <a
          class="inline-flex items-center gap-1 whitespace-nowrap text-muted-foreground hover:text-foreground"
          :href="legalHrefs.membershipAgreement"
          target="_blank"
          rel="noopener noreferrer"
          data-id="user-center-plans-membership-agreement"
          @click.prevent="onOpenLegalDoc(legalHrefs.membershipAgreement)"
        >
          <span>{{ t('userCenter.membershipAgreement', 'Membership agreement') }}</span>
          <ExternalLink class="size-3 shrink-0" />
        </a>
        <a
          class="inline-flex items-center gap-1 whitespace-nowrap text-muted-foreground hover:text-foreground"
          :href="legalHrefs.autoRenewal"
          target="_blank"
          rel="noopener noreferrer"
          data-id="user-center-plans-auto-renewal"
          @click.prevent="onOpenLegalDoc(legalHrefs.autoRenewal)"
        >
          <span>{{ t('userCenter.autoRenewalAgreement', 'Automatic renewal agreement') }}</span>
          <ExternalLink class="size-3 shrink-0" />
        </a>
        <a
          class="inline-flex items-center gap-1 whitespace-nowrap text-muted-foreground hover:text-foreground"
          :href="legalHrefs.privacyPolicy"
          target="_blank"
          rel="noopener noreferrer"
          @click.prevent="onOpenLegalDoc(legalHrefs.privacyPolicy)"
        >
          <span>{{ t('userCenter.privacyPolicy', 'Privacy policy') }}</span>
          <ExternalLink class="size-3 shrink-0" />
        </a>
        <a
          class="inline-flex items-center gap-1 whitespace-nowrap text-muted-foreground hover:text-foreground"
          :href="legalHrefs.termsOfService"
          target="_blank"
          rel="noopener noreferrer"
          @click.prevent="onOpenLegalDoc(legalHrefs.termsOfService)"
        >
          <span>{{ t('userCenter.termsOfService', 'Terms of service') }}</span>
          <ExternalLink class="size-3 shrink-0" />
        </a>
      </footer>
    </div>

    <TokenPacksDialog
      :open="isTokenPacksOpen"
      :skus="tokenSkus"
      :tier="tier"
      :can-pay="checkout.available"
      @close="isTokenPacksOpen = false"
      @buy="onBuySku"
    />
  </div>
</template>
