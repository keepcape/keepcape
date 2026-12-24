<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { LoaderCircle } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { formatDisplayDate } from '@/lib/formatDisplayDate'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import {
  formatOrderAmount,
  getGoodsTypeText,
  getOrderId,
  getOrderKey,
  getPayStatusKind,
  getPayStatusText,
  getPayStatusTone,
  getPaymentPlatformText,
  getPurchaseTypeText,
  searchOrders,
  type Order,
  type TranslateText,
} from '@/user-center/orders'

const { t, language } = useLocale()
const orders = ref<Order[]>([])
const currentPage = ref(1)
const totalPage = ref(1)
const isLoading = ref(false)
const hasError = ref(false)
const isEmpty = computed(() => !isLoading.value && !hasError.value && orders.value.length === 0)

const label = (text: TranslateText) => t(text.key, text.fallback)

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

const statusClass = (status?: number) => {
  const tone = getPayStatusTone(getPayStatusKind(status))
  if (tone === 'success') {
    return 'bg-brand-primary/10 text-brand-primary'
  }
  if (tone === 'danger') {
    return 'bg-destructive/10 text-destructive'
  }
  return 'bg-muted text-muted-foreground'
}

const items = computed(() =>
  orders.value.map((order, index) => {
    const amount = formatOrderAmount(order)
    return {
      key: getOrderKey(order, index),
      title: order.title?.trim() || t('userCenter.orderUnknownTitle', 'Unknown'),
      status: label(getPayStatusText(order.payStatus)),
      statusClass: statusClass(order.payStatus),
      goodsType: label(getGoodsTypeText(order.goodsType)),
      purchaseType: label(getPurchaseTypeText(order.purchasetype)),
      platform: label(getPaymentPlatformText(order.paymentPlatform)),
      currency: amount.currency,
      price: `${amount.symbol}${amount.amount}`,
      orderNumber: getOrderId(order.id),
      createTime: formatTime(order.createTime),
      payTime: formatTime(order.payTime),
    }
  }),
)

const loadOrders = async () => {
  isLoading.value = true
  hasError.value = false
  try {
    if (!hasHostContext()) {
      orders.value = []
      totalPage.value = 1
      return
    }
    const result = await searchOrders(getHostContext().apiClient, currentPage.value)
    orders.value = result.items
    totalPage.value = result.totalPage
  } catch {
    hasError.value = true
    orders.value = []
    totalPage.value = 1
  } finally {
    isLoading.value = false
  }
}

const goToPage = (page: number) => {
  if (isLoading.value || page < 1 || page > totalPage.value || page === currentPage.value) {
    return
  }
  currentPage.value = page
  void loadOrders()
}

onMounted(() => {
  void loadOrders()
})
</script>

<template>
  <div
    class="min-h-0 flex-1 overflow-y-auto px-4 py-4"
    :class="THIN_SCROLLBAR_CLASS"
    data-id="user-center-orders"
  >
    <div class="mx-auto flex w-full max-w-xl flex-col gap-3">
      <div
        v-if="isLoading && !orders.length"
        class="flex min-h-24 items-center justify-center text-sm text-muted-foreground"
        data-id="user-center-orders-loading"
      >
        <LoaderCircle class="size-4 animate-spin" />
        <span class="ms-2">{{ t('userCenter.orderLoading', 'Loading…') }}</span>
      </div>
      <p
        v-else-if="hasError"
        class="px-1 text-sm text-muted-foreground"
        data-id="user-center-orders-error"
      >
        {{ t('userCenter.orderFailed', 'Could not load orders.') }}
      </p>
      <p
        v-else-if="isEmpty"
        class="px-1 text-center text-sm text-muted-foreground"
        data-id="user-center-orders-empty"
      >
        {{ t('userCenter.orderEmpty', 'No orders yet.') }}
      </p>
      <template v-else>
      <article
        v-for="item in items"
        :key="item.key"
        class="rounded-md border px-3 py-3"
        :data-id="`user-center-order-${item.key}`"
      >
        <div class="flex items-start justify-between gap-3">
          <h3 class="min-w-0 flex-1 text-sm font-medium leading-5">
            {{ item.title }}
          </h3>
          <span
            class="shrink-0 rounded-md px-1.5 py-0.5 text-xs leading-4"
            :class="item.statusClass"
            data-id="user-center-order-status"
          >
            {{ item.status }}
          </span>
        </div>
        <dl class="mt-3 flex flex-col gap-2 text-xs">
          <div class="flex items-center justify-between gap-3">
            <dt class="shrink-0 text-muted-foreground">
              {{ t('userCenter.orderGoodsType', 'Item type') }}
            </dt>
            <dd class="min-w-0 text-end">
              {{ item.goodsType }}
            </dd>
          </div>
          <div class="flex items-center justify-between gap-3">
            <dt class="shrink-0 text-muted-foreground">
              {{ t('userCenter.orderPurchaseType', 'Order type') }}
            </dt>
            <dd class="min-w-0 text-end">
              {{ item.purchaseType }}
            </dd>
          </div>
          <div class="flex items-center justify-between gap-3">
            <dt class="shrink-0 text-muted-foreground">
              {{ t('userCenter.orderPayPlatform', 'Payment platform') }}
            </dt>
            <dd class="min-w-0 text-end">
              {{ item.platform }}
            </dd>
          </div>
          <div class="flex items-center justify-between gap-3">
            <dt class="shrink-0 text-muted-foreground">
              {{ t('userCenter.orderAmount', 'Amount') }}
            </dt>
            <dd class="flex min-w-0 items-center justify-end gap-1.5">
              <span
                v-if="item.currency"
                class="text-muted-foreground"
              >
                {{ item.currency }}
              </span>
              <span class="font-medium">
                {{ item.price }}
              </span>
            </dd>
          </div>
          <div
            v-if="item.orderNumber"
            class="flex items-center justify-between gap-3"
          >
            <dt class="shrink-0 text-muted-foreground">
              {{ t('userCenter.orderNumber', 'Order number') }}
            </dt>
            <dd class="min-w-0 truncate text-end">
              {{ item.orderNumber }}
            </dd>
          </div>
          <div
            v-if="item.createTime.label"
            class="flex items-center justify-between gap-3"
          >
            <dt class="shrink-0 text-muted-foreground">
              {{ t('userCenter.orderCreateTime', 'Created') }}
            </dt>
            <dd class="min-w-0 text-end" :title="item.createTime.title">
              {{ item.createTime.label }}
            </dd>
          </div>
          <div
            v-if="item.payTime.label"
            class="flex items-center justify-between gap-3"
          >
            <dt class="shrink-0 text-muted-foreground">
              {{ t('userCenter.orderPayTime', 'Payment time') }}
            </dt>
            <dd class="min-w-0 text-end" :title="item.payTime.title">
              {{ item.payTime.label }}
            </dd>
          </div>
        </dl>
      </article>
      <nav
        v-if="totalPage > 1"
        class="flex items-center justify-end gap-2"
        data-id="user-center-orders-pager"
      >
        <Button
          type="button"
          variant="outline"
          size="sm"
          :disabled="isLoading || currentPage <= 1"
          @click="goToPage(currentPage - 1)"
        >
          {{ t('userCenter.orderPrev', 'Previous') }}
        </Button>
        <span class="min-w-16 text-center text-sm">
          {{ t('userCenter.orderPage', '{current} / {total}', { current: currentPage, total: totalPage }) }}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          :disabled="isLoading || currentPage >= totalPage"
          @click="goToPage(currentPage + 1)"
        >
          {{ t('userCenter.orderNext', 'Next') }}
        </Button>
      </nav>
      </template>
    </div>
  </div>
</template>
