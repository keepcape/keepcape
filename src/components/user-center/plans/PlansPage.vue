<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import type { Swiper as SwiperInstance } from 'swiper'
import { Swiper, SwiperSlide } from 'swiper/vue'
import 'swiper/css'
import { ExternalLink, LoaderCircle } from '@lucide/vue'
import { resolveUiTextDirection } from '@/components/reader-chrome/textDirection'
import { isTouchUi } from '@/composables'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useCurrentUser } from '@/components/user/useCurrentUser'
import { useLocale } from '@/i18n'
import { useHomeShellStore } from '@/stores'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { resolvePlanRequestLanguage, searchVipPlans } from '@/user-center/plans/fetchPlans'
import { loadStoreDisplayPrices, storeDisplayPrices } from './storeDisplayPrices'
import PlanSkuCard from './PlanSkuCard.vue'
import { useCheckout } from '@/stores/useCheckoutStore'
import { legalDocHrefs } from '@/user-center/legalDocHrefs'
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
} from '@/user-center/plans/planTypes'

const { t, language } = useLocale()
const legalHrefs = computed(() => legalDocHrefs(language.value))
const pageDir = computed(() => {
  void language.value
  return resolveUiTextDirection()
})
const canSwipeTabs = isTouchUi()
const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches
const catalogSlideSpeed = prefersReducedMotion() ? 0 : 300

const onOpenLegalDoc = (href: string) => {
  if (!hasHostContext()) {
    window.open(href, '_blank', 'noopener,noreferrer')
    return
  }
  void getHostContext().urlOpener.openUrl(href)
}
const homeShell = useHomeShellStore()
const checkout = useCheckout()
const canPay = computed(() =>
  hasHostContext() ? getHostContext().services.checkout.canCheckout() : false,
)
type PlansCatalogTab = 'membership' | 'tokens'

const skus = ref<PlanSku[]>([])
const isLoading = ref(true)
const hasError = ref(false)
const isRestoringPurchases = ref(false)
const catalogTabs: PlansCatalogTab[] = ['membership', 'tokens']
const catalogTab = ref<PlansCatalogTab>('membership')
const swiperInstance = ref<SwiperInstance | null>(null)
const selectedPeriod = ref<PlanBillingPeriod | null>(null)
let programmaticSlides = 0
const canRestorePurchases = computed(() =>
  hasHostContext() ? getHostContext().services.restorePurchases.canRestore() : false,
)
const catalogIndex = (tab: PlansCatalogTab) => (tab === 'tokens' ? 1 : 0)
const initialCatalogSlide = computed(() => catalogIndex(catalogTab.value))

const slideToCatalog = (tab: PlansCatalogTab, speed?: number) => {
  const swiper = swiperInstance.value
  const index = catalogIndex(tab)
  if (!swiper || swiper.destroyed || swiper.activeIndex === index) {
    return
  }
  programmaticSlides += 1
  swiper.slideTo(index, speed ?? catalogSlideSpeed)
  void nextTick(() => {
    programmaticSlides = Math.max(0, programmaticSlides - 1)
  })
}

const selectCatalogTab = (tab: PlansCatalogTab) => {
  if (catalogTab.value !== tab) {
    catalogTab.value = tab
  }
  slideToCatalog(tab)
}

const onSwiper = (swiper: SwiperInstance) => {
  swiperInstance.value = swiper
  programmaticSlides += 1
  swiper.changeLanguageDirection(pageDir.value)
  const index = catalogIndex(catalogTab.value)
  if (swiper.activeIndex !== index) {
    swiper.slideTo(index, 0)
  }
  void nextTick(() => {
    programmaticSlides = Math.max(0, programmaticSlides - 1)
  })
}

const onSlideChange = (swiper: SwiperInstance) => {
  if (programmaticSlides > 0 || !swiper.width) {
    return
  }
  const tab = catalogTabs[swiper.activeIndex]
  if (!tab || tab === catalogTab.value) {
    return
  }
  catalogTab.value = tab
}

const currentUser = useCurrentUser(() =>
  hasHostContext() ? getHostContext().services.userSession : undefined,
)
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
    const host = getHostContext()
    const catalog = await searchVipPlans(host.apiClient, resolvePlanRequestLanguage(host.device))
    skus.value = catalog.skus
    await loadStoreDisplayPrices(host.services.checkout, catalog.skus)
  } catch {
    hasError.value = true
    skus.value = []
  } finally {
    isLoading.value = false
  }
}

const onBuySku = (sku: PlanSku) => {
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

const onRestorePurchases = async () => {
  if (isRestoringPurchases.value) {
    return
  }
  isRestoringPurchases.value = true
  try {
    await getHostContext().services.restorePurchases.restore(t)
  } finally {
    isRestoringPurchases.value = false
  }
}

onMounted(async () => {
  if (homeShell.consumePlansAnchor() === 'tokens') {
    catalogTab.value = 'tokens'
  }
  await load()
})
</script>

<template>
  <div
    class="plans-page relative flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4"
    data-id="user-center-plans-page"
  >
    <div class="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col">
      <section class="flex min-h-0 flex-1 flex-col" data-id="user-center-plans-subscriptions">
        <div
          class="flex shrink-0 overflow-hidden rounded-full border border-border/40"
          data-id="user-center-plans-catalog-tabs"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            class="flex-1 px-3 py-2 text-sm"
            :class="
              catalogTab === 'membership'
                ? 'bg-muted font-medium'
                : 'bg-transparent text-muted-foreground'
            "
            data-id="user-center-plans-tab-membership"
            :aria-selected="catalogTab === 'membership'"
            @click="selectCatalogTab('membership')"
          >
            {{ t('userCenter.plansSubscriptions', 'Membership') }}
          </button>
          <button
            type="button"
            role="tab"
            class="flex-1 px-3 py-2 text-sm"
            :class="
              catalogTab === 'tokens'
                ? 'bg-muted font-medium'
                : 'bg-transparent text-muted-foreground'
            "
            data-id="user-center-plans-tab-tokens"
            :aria-selected="catalogTab === 'tokens'"
            @click="selectCatalogTab('tokens')"
          >
            {{ t('userCenter.plansTokenPacks', 'Token packs') }}
          </button>
        </div>
        <div class="relative mt-3 min-h-0 flex-1">
          <div
            v-if="isLoading"
            class="flex h-full min-h-24 items-center justify-center text-sm text-muted-foreground"
            data-id="user-center-plans-loading"
          >
            <LoaderCircle class="size-4 animate-spin" />
            <span class="ms-2">{{ t('userCenter.plansLoading', 'Loading…') }}</span>
          </div>
          <p
            v-else-if="hasError"
            class="px-1 text-sm text-muted-foreground"
            data-id="user-center-plans-error"
          >
            {{ t('userCenter.plansFailed', 'Could not load plans.') }}
          </p>
          <swiper
            v-else
            :key="pageDir"
            class="plans-catalog__swiper h-full min-h-0"
            :dir="pageDir"
            :initial-slide="initialCatalogSlide"
            :space-between="16"
            :nested="true"
            :threshold="12"
            :resistance-ratio="0.85"
            :simulate-touch="false"
            :allow-touch-move="canSwipeTabs"
            :speed="catalogSlideSpeed"
            :observer="true"
            :observe-parents="true"
            data-id="user-center-plans-catalog-swiper"
            @swiper="onSwiper"
            @slide-change="onSlideChange"
          >
            <swiper-slide
              class="plans-catalog__slide"
              data-id="user-center-plans-membership-panel"
              :aria-hidden="catalogTab !== 'membership'"
              :inert="catalogTab !== 'membership' || undefined"
            >
              <div class="plans-catalog__scroll" :class="THIN_SCROLLBAR_CLASS">
                <p
                  v-if="!hasCatalog"
                  class="px-1 text-sm text-muted-foreground"
                  data-id="user-center-plans-empty"
                >
                  {{ t('userCenter.plansEmpty', 'No plans are available right now.') }}
                </p>
                <template v-else>
                  <div
                    v-if="usePeriodTabs"
                    class="flex justify-center gap-1.5 pt-2"
                    data-id="user-center-plans-period-tabs"
                    role="tablist"
                  >
                    <button
                      v-for="period in visiblePeriods"
                      :key="period"
                      type="button"
                      role="tab"
                      class="rounded-md px-2.5 py-1 text-xs"
                      :class="
                        activePeriod === period
                          ? 'bg-foreground/10 font-medium text-foreground'
                          : 'text-muted-foreground hover:bg-foreground/5'
                      "
                      :data-id="`user-center-plans-period-${period}`"
                      :aria-selected="activePeriod === period"
                      @click="selectedPeriod = period"
                    >
                      <span class="relative">
                        {{ periodTabLabel(period) }}
                        <span
                          v-if="period === 'year'"
                          class="absolute start-full top-0 z-10 -translate-y-1/2 whitespace-nowrap rounded-full bg-brand-primary px-1.5 py-0.5 text-[10px] leading-3 text-brand-primary-foreground"
                          data-id="user-center-plans-period-year-off"
                        >
                          {{ t('userCenter.plansYearlyOff', '20% off') }}
                        </span>
                      </span>
                    </button>
                  </div>
                  <div
                    class="grid grid-cols-1 gap-3 sm:grid-cols-2"
                    :class="usePeriodTabs ? 'mt-3' : ''"
                  >
                    <PlanSkuCard
                      v-for="sku in visibleSkus"
                      :key="sku.id || sku.title"
                      :sku="sku"
                      :kind="resolveServiceKind(sku)"
                      :tier="tier"
                      :can-pay="canPay"
                      :store-price="storePriceFor(sku.planId)"
                      :recommended="resolveServiceKind(sku) === 'pro'"
                      @buy="onBuySku"
                    />
                  </div>
                </template>
                <button
                  v-if="canRestorePurchases"
                  type="button"
                  class="mt-4 inline-flex items-center gap-1 self-start px-1 text-sm text-muted-foreground hover:text-foreground disabled:opacity-50"
                  :disabled="isRestoringPurchases"
                  data-id="user-center-plans-restore-purchase"
                  @click="onRestorePurchases"
                >
                  <LoaderCircle v-if="isRestoringPurchases" class="size-4 animate-spin" />
                  {{ t('share_restore_purchases', 'Restore purchases') }}
                </button>
                <footer
                  class="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1 pb-2 text-xs"
                >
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
                    <span>{{
                      t('userCenter.autoRenewalAgreement', 'Automatic renewal agreement')
                    }}</span>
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
            </swiper-slide>
            <swiper-slide
              class="plans-catalog__slide"
              data-id="user-center-plans-tokens-panel"
              :aria-hidden="catalogTab !== 'tokens'"
              :inert="catalogTab !== 'tokens' || undefined"
            >
              <div class="plans-catalog__scroll" :class="THIN_SCROLLBAR_CLASS">
                <p class="px-1 text-xs text-muted-foreground">
                  {{ t('userCenter.plansTokenHint', 'A one-time purchase.') }}
                </p>
                <div
                  v-if="tokenSkus.length"
                  class="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2"
                  data-id="user-center-plans-tokens-list"
                >
                  <PlanSkuCard
                    v-for="sku in tokenSkus"
                    :key="sku.id || sku.title"
                    :sku="sku"
                    kind="token"
                    :tier="tier"
                    :can-pay="canPay"
                    :store-price="storePriceFor(sku.planId)"
                    @buy="onBuySku"
                  />
                </div>
                <p
                  v-else
                  class="mt-3 px-1 text-sm text-muted-foreground"
                  data-id="user-center-plans-tokens-empty"
                >
                  {{ t('userCenter.plansTokenEmpty', 'No token packs are available right now.') }}
                </p>
                <button
                  v-if="canRestorePurchases"
                  type="button"
                  class="mt-4 inline-flex items-center gap-1 self-start px-1 text-sm text-muted-foreground hover:text-foreground disabled:opacity-50"
                  :disabled="isRestoringPurchases"
                  data-id="user-center-plans-restore-purchase"
                  @click="onRestorePurchases"
                >
                  <LoaderCircle v-if="isRestoringPurchases" class="size-4 animate-spin" />
                  {{ t('share_restore_purchases', 'Restore purchases') }}
                </button>
              </div>
            </swiper-slide>
          </swiper>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
/* The class stays so HomePager can inset the shelf header; this shell itself does not scroll. */
.plans-page.overflow-y-auto {
  overflow: hidden;
}

.plans-catalog__swiper {
  width: 100%;
}

.plans-catalog__swiper :deep(.swiper-wrapper),
.plans-catalog__swiper :deep(.swiper-slide) {
  height: 100%;
}

.plans-catalog__slide {
  min-height: 0;
  overflow: hidden;
}

.plans-catalog__scroll {
  height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
}
</style>
