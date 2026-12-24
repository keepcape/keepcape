<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { LoaderCircle } from '@lucide/vue'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { formatDisplayDate } from '@/lib/formatDisplayDate'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import {
  fetchPromotionOrders,
  formatPromotionMoney,
  PROMOTION_ORDER_PAGE_SIZE,
  type PromotionOrder,
} from '@/user-center/referrals/promotion'

const { t, language } = useLocale()
const orders = ref<PromotionOrder[]>([])
const recordCount = ref(0)
const page = ref(1)
const isLoading = ref(false)
const isLoadingMore = ref(false)
const hasError = ref(false)
const hasMoreError = ref(false)
const scroller = ref<HTMLElement | null>(null)
const hasMore = computed(() => orders.value.length < recordCount.value)

const formatTime = (value?: Date | string) => {
  if (value == null || value === '') {
    return { label: '', title: '' }
  }
  return formatDisplayDate(value, {
    locale: language.value,
    todayLabel: t('reader.dateToday', 'Today'),
    yesterdayLabel: t('reader.dateYesterday', 'Yesterday'),
  })
}

const money = (amount?: number, symbol?: string) => formatPromotionMoney(amount, symbol?.trim() || '')

const statusText = (status?: string) => {
  if (status === 'confirmed') {
    return t('userCenter.promotionCommissionConfirmed', 'Settled')
  }
  if (status === 'cancelled') {
    return t('userCenter.promotionCommissionCancelled', 'Refunded')
  }
  return t('userCenter.promotionCommissionPending', 'Awaiting settlement')
}

const statusClass = (status?: string) => {
  if (status === 'confirmed') {
    return 'bg-brand-primary/10 text-brand-primary'
  }
  if (status === 'cancelled') {
    return 'bg-destructive/10 text-destructive'
  }
  return 'bg-muted text-muted-foreground'
}

const load = async () => {
  isLoading.value = true
  hasError.value = false
  hasMoreError.value = false
  page.value = 1
  try {
    if (!hasHostContext()) {
      orders.value = []
      recordCount.value = 0
      return
    }
    const result = await fetchPromotionOrders(getHostContext().apiClient, 1, PROMOTION_ORDER_PAGE_SIZE)
    orders.value = result.items
    recordCount.value = result.recordCount
  } catch {
    hasError.value = true
  } finally {
    isLoading.value = false
  }
  await fill()
}

const loadMore = async () => {
  if (isLoading.value || isLoadingMore.value || !hasMore.value || !hasHostContext()) {
    return false
  }
  isLoadingMore.value = true
  hasMoreError.value = false
  try {
    const nextPage = page.value + 1
    const result = await fetchPromotionOrders(getHostContext().apiClient, nextPage, PROMOTION_ORDER_PAGE_SIZE)
    if (result.items.length === 0) {
      recordCount.value = orders.value.length
      return false
    }
    page.value = nextPage
    recordCount.value = result.recordCount
    const seen = new Set(orders.value.map((order) => String(order.id)))
    orders.value = orders.value.concat(result.items.filter((order) => !seen.has(String(order.id))))
    return true
  } catch {
    hasMoreError.value = true
    return false
  } finally {
    isLoadingMore.value = false
  }
}

const fill = async () => {
  await nextTick()
  const element = scroller.value
  if (!element || !hasMore.value || hasMoreError.value || isLoading.value) {
    return
  }
  if (element.scrollHeight <= element.clientHeight + 8) {
    const loaded = await loadMore()
    if (loaded) {
      await fill()
    }
  }
}

const onScroll = () => {
  const element = scroller.value
  if (!element || isLoadingMore.value || !hasMore.value) {
    return
  }
  if (element.scrollHeight - element.scrollTop - element.clientHeight > 120) {
    return
  }
  void loadMore().then((loaded) => {
    if (loaded) {
      return fill()
    }
    return undefined
  })
}

onMounted(() => {
  void load()
})
</script>

<template>
  <div
    ref="scroller"
    class="min-h-0 flex-1 overflow-y-auto px-4 py-4"
    :class="THIN_SCROLLBAR_CLASS"
    data-id="user-center-promotion-orders"
    @scroll.passive="onScroll"
  >
    <div class="mx-auto flex w-full max-w-xl flex-col gap-2">
      <div
        v-if="isLoading"
        class="flex min-h-24 items-center justify-center text-sm text-muted-foreground"
        data-id="user-center-promotion-orders-loading"
      >
        <LoaderCircle class="size-4 animate-spin" />
        <span class="ms-2">{{ t('userCenter.promotionLoading', 'Loading…') }}</span>
      </div>
      <p
        v-else-if="hasError"
        class="px-1 text-sm text-muted-foreground"
        data-id="user-center-promotion-orders-error"
      >
        {{ t('userCenter.promotionLoadFailed', 'Could not load referrals.') }}
      </p>
      <p
        v-else-if="orders.length === 0"
        class="px-1 py-4 text-center text-sm text-muted-foreground"
        data-id="user-center-promotion-empty"
      >
        {{ t('userCenter.promotionEmptyOrders', 'No referral orders yet. Share your code with a friend.') }}
      </p>
      <template v-else>
      <article
        v-for="order in orders"
        :key="String(order.id)"
        class="rounded-md border px-3 py-3"
      >
        <div class="flex items-start justify-between gap-3">
          <h3 class="min-w-0 flex-1 text-sm font-medium leading-5">
            {{ order.title?.trim() || t('userCenter.orderUnknownTitle', 'Unknown') }}
          </h3>
          <span
            class="shrink-0 rounded-md px-1.5 py-0.5 text-xs leading-4"
            :class="statusClass(order.commissionStatus)"
          >
            {{ statusText(order.commissionStatus) }}
          </span>
        </div>
        <p
          class="mt-2 text-xs text-muted-foreground"
          :title="formatTime(order.payTime || order.createTime).title"
        >
          {{ formatTime(order.payTime || order.createTime).label }}
        </p>
        <p
          class="mt-1 text-sm tabular-nums"
          dir="ltr"
        >
          {{ t('userCenter.promotionPaid', 'Paid {amount}', { amount: money(order.totalMoney, order.currencySymbol) }) }}
        </p>
        <p
          class="mt-1 text-sm tabular-nums text-muted-foreground"
          dir="ltr"
        >
          {{ t('userCenter.promotionDiscountLine', 'Discount {amount}', { amount: money(order.discountAmount, order.currencySymbol) }) }}
          ·
          {{ t('userCenter.promotionCommissionLine', 'Earnings {amount}', { amount: money(order.commissionAmount, order.currencySymbol) }) }}
        </p>
      </article>
      <div
        v-if="isLoadingMore"
        class="flex items-center justify-center py-2 text-sm text-muted-foreground"
        data-id="user-center-promotion-orders-more"
      >
        <LoaderCircle class="size-4 animate-spin" />
      </div>
      <p
        v-else-if="hasMoreError"
        class="px-1 py-2 text-sm text-muted-foreground"
        data-id="user-center-promotion-orders-more-error"
      >
        {{ t('userCenter.promotionLoadFailed', 'Could not load referrals.') }}
      </p>
      </template>
    </div>
  </div>
</template>
