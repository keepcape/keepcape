<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ChevronDown, ChevronRight, Copy, LoaderCircle } from '@lucide/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { Button } from '@/components/ui/button'
import { useAdaptiveChrome } from '@/composables'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { useHomeShellStore } from '@/stores'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { useNotifier } from '@/notifier/useNotifier'
import PromotionAmountHint from './PromotionAmountHint.vue'
import {
  buildPromotionTrend,
  fetchCommissionBalances,
  fetchPromotionMine,
  formatPromotionMoney,
  formatPromotionPercent,
  joinPromotion,
  type PromotionBalance,
  type PromotionCodeItem,
  type PromotionCurrencySummary,
  type PromotionMine,
  type PromotionPayoutTotal,
} from '@/user-center/referrals/promotion'

const { t, language } = useLocale()
const homeShell = useHomeShellStore()
const { isCoarsePointer } = useAdaptiveChrome()
const mine = ref<PromotionMine | null>(null)
const balances = ref<PromotionBalance[]>([])
const isLoading = ref(false)
const isJoining = ref(false)
const hasError = ref(false)
const joinError = ref('')
const inviterCode = ref('')
const hoveredDateKey = ref('')
const selectedDateKey = ref('')
const isOtherCodesOpen = ref(false)

const isJoined = computed(() => mine.value?.joined === true)
const codes = computed(() => mine.value?.codes ?? [])
const defaultCode = computed(() => codes.value.find((item) => item.isDefault === 1))
const extraCodes = computed(() => codes.value.filter((item) => item.isDefault !== 1))
const featuredCode = computed(() => extraCodes.value[0] ?? defaultCode.value)
const otherCodes = computed(() => {
  const featured = featuredCode.value
  if (!featured) {
    return []
  }
  return codes.value.filter((item) => item !== featured)
})
const summary = computed(() => mine.value?.summary)
const currencySummaries = computed((): PromotionCurrencySummary[] => {
  const rows = summary.value?.currencies ?? []
  if (rows.length > 0) {
    return rows
  }
  return [
    {
      currencySymbol: summary.value?.currencySymbol,
      orderCount: summary.value?.orderCount ?? 0,
      earningsAmount: summary.value?.earningsAmount ?? 0,
      pendingAmount: summary.value?.pendingAmount ?? 0,
      confirmedAmount: summary.value?.confirmedAmount ?? 0,
    },
  ]
})
const defaultPromotionRate = 0.1
const friendRate = computed(() =>
  formatPromotionPercent(mine.value?.defaultBuyerDiscountRate ?? defaultPromotionRate),
)
const commissionRate = computed(() =>
  formatPromotionPercent(mine.value?.defaultPromoterCommissionRate ?? defaultPromotionRate),
)
type PromotionTrendSegment = {
  symbol: string
  amount: number
  colorIndex: number
}

type PromotionTrendColumn = {
  dateKey: string
  date: Date
  segments: PromotionTrendSegment[]
}

const CHART_SEGMENT_CLASS = [
  // { base: 'bg-chart-1/70', active: 'bg-chart-1' },
  // { base: 'bg-chart-2/70', active: 'bg-chart-2' },
  { base: 'bg-chart-3/70', active: 'bg-chart-3' },
  { base: 'bg-chart-4/70', active: 'bg-chart-4' },
  { base: 'bg-chart-5/70', active: 'bg-chart-5' },
]

const trendColumns = computed((): PromotionTrendColumn[] => {
  const symbols = [...new Set(currencySummaries.value.map((item) => item.currencySymbol?.trim() || ''))]
  const series = (symbols.length > 0 ? symbols : ['']).map((symbol, colorIndex) => ({
    symbol,
    colorIndex,
    days: buildPromotionTrend(summary.value?.recentDays, symbol),
  }))
  const dayCount = series[0]?.days.length ?? 0
  const columns: PromotionTrendColumn[] = []
  for (let index = 0; index < dayCount; index += 1) {
    const day = series[0]?.days[index]
    if (!day) {
      continue
    }
    columns.push({
      dateKey: day.dateKey,
      date: day.date,
      segments: series.map((item) => ({
        symbol: item.symbol,
        amount: item.days[index]?.amount ?? 0,
        colorIndex: item.colorIndex,
      })),
    })
  }
  return columns
})

const segmentWeight = (segment: PromotionTrendSegment) => (segment.amount > 0 ? segment.amount : 0)

const columnWeight = (column: PromotionTrendColumn) =>
  column.segments.reduce((total, segment) => total + segmentWeight(segment), 0)

const maxColumnWeight = computed(() => Math.max(0, ...trendColumns.value.map((column) => columnWeight(column))))

const formatDayLabel = (date: Date) =>
  date.toLocaleDateString(language.value, { month: 'numeric', day: 'numeric' })

const activeTrendColumn = computed(() => {
  const key = hoveredDateKey.value || selectedDateKey.value
  return trendColumns.value.find((column) => column.dateKey === key) ?? trendColumns.value.at(-1)
})

const activeTrendLabel = computed(() => {
  const column = activeTrendColumn.value
  if (!column) {
    return ''
  }
  return t('userCenter.promotionDayEarnings', '{date} · {amount}', {
    date: formatDayLabel(column.date),
    amount: column.segments.map((segment) => money(segment.amount, segment.symbol)).join(' · '),
  })
})

const barHeight = (column: PromotionTrendColumn) => {
  const weight = columnWeight(column)
  if (maxColumnWeight.value <= 0 || weight <= 0) {
    return '2px'
  }
  return `${Math.max(8, Math.round((weight / maxColumnWeight.value) * 100))}%`
}

const isTrendActive = (column: PromotionTrendColumn) =>
  (hoveredDateKey.value || selectedDateKey.value) === column.dateKey

const segmentClass = (segment: PromotionTrendSegment, active: boolean) => {
  if (trendColumns.value[0]?.segments.length === 1) {
    return active ? 'bg-primary' : 'bg-primary/70'
  }
  const palette = CHART_SEGMENT_CLASS[segment.colorIndex % CHART_SEGMENT_CLASS.length]
  return active ? palette.active : palette.base
}

const legendSegments = computed(() => trendColumns.value[0]?.segments ?? [])

const onSelectTrendDay = (column: PromotionTrendColumn) => {
  selectedDateKey.value = column.dateKey
}

const selectLatestTrendDay = () => {
  hoveredDateKey.value = ''
  const latestUsed = [...trendColumns.value].reverse().find((column) => column.segments.some((segment) => segment.amount > 0))
  selectedDateKey.value = latestUsed?.dateKey ?? trendColumns.value.at(-1)?.dateKey ?? ''
}

const onOpenOrders = () => {
  homeShell.openUserSection('promotionOrders')
}

const onOpenSettlement = () => {
  homeShell.openUserSection('promotionSettlement')
}

const onOpenRules = () => {
  homeShell.openUserSection('promotionRules')
}

const money = (amount?: number, symbol?: string) => formatPromotionMoney(amount, symbol?.trim() || '')

const currencyAmountLine = (amount: (item: PromotionCurrencySummary) => number | undefined) =>
  currencySummaries.value.map((item) => money(amount(item), item.currencySymbol)).join(' · ')

const fallbackSymbol = computed(() => currencySummaries.value[0]?.currencySymbol?.trim() || '¥')

const last7EarningsLine = computed(() => {
  const totals = new Map<string, number>()
  for (const column of trendColumns.value) {
    for (const segment of column.segments) {
      totals.set(segment.symbol, (totals.get(segment.symbol) ?? 0) + segment.amount)
    }
  }
  if (totals.size === 0) {
    return money(0, fallbackSymbol.value)
  }
  return [...totals.entries()].map(([symbol, amount]) => money(amount, symbol)).join(' · ')
})

const moneyLine = (rows: PromotionPayoutTotal[]) => {
  if (rows.length === 0) {
    return money(0, fallbackSymbol.value)
  }
  return rows.map((item) => money(item.amount, item.currencySymbol)).join(' · ')
}

const balanceLine = computed(() =>
  moneyLine(balances.value.map((item) => ({ currencySymbol: item.currencySymbol, amount: item.availableAmount }))),
)

const paidLine = computed(() => moneyLine(summary.value?.paidCurrencies ?? []))

const processingRows = computed(() =>
  (summary.value?.processingCurrencies ?? []).filter((item) => (item.amount ?? 0) > 0),
)

const processingLine = computed(() => (processingRows.value.length > 0 ? moneyLine(processingRows.value) : ''))

const orderCountLabel = computed(() =>
  t('userCenter.promotionOrderCountLine', '{count} orders', { count: summary.value?.orderCount ?? 0 }),
)

const copyText = async (value: string) => {
  const text = value.trim()
  if (!text) {
    return
  }
  try {
    await getHostContext().clipboard.writeText(text)
    useNotifier().success(t('userCenter.promotionCopied', 'Copied'))
  } catch {
    useNotifier().error(t('userCenter.promotionCopyFailed', 'Could not copy'))
  }
}

const load = async () => {
  isLoading.value = true
  hasError.value = false
  try {
    if (!hasHostContext()) {
      mine.value = { joined: false, codes: [] }
      balances.value = []
      return
    }
    const apiClient = getHostContext().apiClient
    const [nextMine, nextBalances] = await Promise.all([
      fetchPromotionMine(apiClient),
      fetchCommissionBalances(apiClient),
    ])
    mine.value = nextMine
    balances.value = nextBalances
    selectLatestTrendDay()
  } catch {
    hasError.value = true
  } finally {
    isLoading.value = false
  }
}

const onJoin = async () => {
  if (isJoining.value || !hasHostContext()) {
    return
  }
  isJoining.value = true
  joinError.value = ''
  try {
    const apiClient = getHostContext().apiClient
    mine.value = await joinPromotion(apiClient, inviterCode.value)
    try {
      balances.value = await fetchCommissionBalances(apiClient)
    } catch {
      balances.value = []
    }
    selectLatestTrendDay()
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    joinError.value =
      message === 'promotion_closed'
        ? t('userCenter.promotionClosed', 'Referrals are not open yet.')
        : message === 'promotion_self'
          ? t('userCenter.checkoutCodeSelf', 'You cannot use your own referral code.')
          : message === 'promotion_invalid'
            ? t('userCenter.checkoutCodeInvalid', 'Invalid referral code.')
            : t('userCenter.promotionJoinFailed', 'Could not start referring.')
  } finally {
    isJoining.value = false
  }
}

const rateLabel = (item: PromotionCodeItem) => {
  const discount = formatPromotionPercent(item.buyerDiscountRate)
  const commission = formatPromotionPercent(item.promoterCommissionRate)
  return t('userCenter.promotionCodeRates', 'Friends save {discount}. You earn {commission}.', {
    discount,
    commission,
  })
}

const codeTitle = (item: PromotionCodeItem) =>
  item.isDefault === 1
    ? t('userCenter.promotionCode', 'Referral code')
    : t('userCenter.promotionTargeted', 'Invitation code')

onMounted(() => {
  void load()
})
</script>

<template>
  <div
    class="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4 mb-4"
    :class="THIN_SCROLLBAR_CLASS"
    data-id="user-center-promotion"
  >
    <div class="mx-auto flex min-h-full w-full max-w-xl flex-1 flex-col gap-4">
      <div
        v-if="isLoading"
        class="flex min-h-24 items-center justify-center text-sm text-muted-foreground"
        data-id="user-center-promotion-loading"
      >
        <LoaderCircle class="size-4 animate-spin" />
        <span class="ms-2">{{ t('userCenter.promotionLoading', 'Loading…') }}</span>
      </div>
      <p
        v-else-if="hasError"
        class="px-1 text-sm text-muted-foreground"
        data-id="user-center-promotion-error"
      >
        {{ t('userCenter.promotionLoadFailed', 'Could not load referrals.') }}
      </p>
      <section
        v-else-if="!isJoined"
        class="flex flex-1 flex-col justify-center"
        data-id="user-center-promotion-join"
      >
        <Button
          type="button"
          class="w-full  text-lg h-auto"
          :disabled="isJoining"
          data-id="user-center-promotion-join-button"
          @click="onJoin"
        >
          <LoaderCircle
            v-if="isJoining"
            class="size-4 animate-spin"
          />
          {{ t('userCenter.promotionJoin', 'Start referring') }}
        </Button>
        <p
          v-if="joinError"
          class="mt-2 text-sm text-destructive"
          data-id="user-center-promotion-join-error"
        >
          {{ joinError }}
        </p>
        <p
          v-if="friendRate"
          class="mt-4 text-sm text-muted-foreground text-center"
        >
          {{ t('userCenter.promotionFriendDiscount', 'Friends save {percent}.', { percent: friendRate }) }}
        </p>
        <p
          v-if="commissionRate"
          class="text-sm text-muted-foreground text-center"
          :class="friendRate ? 'mt-1' : 'mt-4'"
        >
          {{ t('userCenter.promotionYourCommission', 'You earn {percent} of the original price.', { percent: commissionRate }) }}
        </p>
      </section>
      <template v-else>
        <section
          class="flex flex-col gap-2"
          data-id="user-center-promotion-summary"
        >
          <div
            class="rounded-xl border px-3 py-2"
            data-id="user-center-promotion-balance"
          >
            <div class="flex items-center gap-0.5">
              <p class="text-xs text-muted-foreground">
                {{ t('userCenter.promotionMyBalance', 'My balance') }}
              </p>
              <PromotionAmountHint
                :text="t('userCenter.promotionBalanceHelp', 'Commission that has been credited and is still available. You can use it to buy Membership or token packs, or wait for it to be paid to your account.')"
              />
            </div>
            <p class="mt-1 whitespace-nowrap text-lg font-semibold tabular-nums">
              <span dir="ltr">{{ balanceLine }}</span>
            </p>
            <div
              class="mt-1 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-sm text-muted-foreground"
              data-id="user-center-promotion-paid"
            >
              <span>{{ t('userCenter.promotionPayoutPaid', 'Paid') }}</span>
              <PromotionAmountHint
                :text="t('userCenter.promotionPaidHelp', 'Amount already sent to your payout account. Money marked as sending has left your balance but has not arrived yet.')"
              />
              <span
                class="tabular-nums"
                dir="ltr"
              >{{ paidLine }}</span>
              <template v-if="processingLine">
                <span aria-hidden="true">·</span>
                <span>{{ t('userCenter.promotionPayingOut', 'Sending') }}</span>
                <span
                  class="tabular-nums"
                  dir="ltr"
                >{{ processingLine }}</span>
              </template>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div
              class="rounded-xl border px-3 py-2"
              data-id="user-center-promotion-pending"
            >
              <div class="flex items-center gap-0.5">
                <p class="text-xs text-muted-foreground">
                  {{ t('userCenter.promotionCommissionPending', 'Awaiting settlement') }}
                </p>
                <PromotionAmountHint
                  :text="t('userCenter.promotionPendingHelp', 'Commission from paid orders that has not been credited yet. It is added to your balance once credited.')"
                />
              </div>
              <p class="mt-1 whitespace-nowrap text-lg font-semibold tabular-nums">
                <span dir="ltr">{{ currencyAmountLine((item) => item.pendingAmount) }}</span>
              </p>
            </div>
            <div
              class="rounded-xl border px-3 py-2"
              data-id="user-center-promotion-earnings"
            >
              <div class="flex items-center gap-0.5">
                <p class="text-xs text-muted-foreground">
                  {{ t('userCenter.promotionEarnings', 'Total earnings') }}
                </p>
                <PromotionAmountHint
                  :text="t('userCenter.promotionEarningsHelp', 'Total commission so far, including amounts still awaiting settlement and amounts already credited. The count below is the number of orders behind these earnings.')"
                />
              </div>
              <p class="mt-1 whitespace-nowrap text-lg font-semibold tabular-nums">
                <span dir="ltr">{{ currencyAmountLine((item) => item.earningsAmount) }}</span>
              </p>
              <p class="mt-1 text-xs text-muted-foreground tabular-nums">
                {{ orderCountLabel }}
              </p>
            </div>
          </div>
        </section>
        <section
          class="rounded-xl border px-3 py-4"
          data-id="user-center-promotion-trend"
        >
          <p class="text-xs font-medium text-muted-foreground">
            {{ t('userCenter.promotionLast7Days', 'Earnings, last 7 days') }}
          </p>
          <p
            class="mt-1 text-xs tabular-nums text-muted-foreground"
            dir="ltr"
            data-id="user-center-promotion-last7-total"
          >
            {{ last7EarningsLine }}
          </p>
          <div
            v-if="legendSegments.length > 1"
            class="mt-2 flex flex-wrap gap-x-3 gap-y-1"
            data-id="user-center-promotion-chart-legend"
          >
            <span
              v-for="segment in legendSegments"
              :key="segment.symbol || segment.colorIndex"
              class="inline-flex items-center gap-1 text-xs text-muted-foreground"
            >
              <span
                class="size-2 rounded-sm"
                :class="segmentClass(segment, true)"
              />
              <span dir="ltr">{{ segment.symbol }}</span>
            </span>
          </div>
          <div
            class="mt-4"
            data-id="user-center-promotion-chart"
          >
            <div class="flex h-28 items-end gap-1.5">
              <button
                v-for="column in trendColumns"
                :key="column.dateKey"
                type="button"
                class="flex min-w-0 flex-1 flex-col items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                :data-id="`user-center-promotion-day-${column.dateKey}`"
                :title="column.segments.map((segment) => money(segment.amount, segment.symbol)).join(' · ')"
                @click="onSelectTrendDay(column)"
                @mouseenter="hoveredDateKey = column.dateKey"
                @mouseleave="hoveredDateKey = ''"
              >
                <div class="flex h-24 w-full items-end justify-center">
                  <div
                    class="flex w-full max-w-6 flex-col-reverse overflow-hidden rounded-t-sm"
                    :class="columnWeight(column) <= 0 ? (isTrendActive(column) ? 'bg-muted-foreground/40' : 'bg-muted') : ''"
                    :style="{ height: barHeight(column) }"
                  >
                    <div
                      v-for="segment in column.segments"
                      :key="`${column.dateKey}-${segment.symbol}`"
                      class="w-full"
                      :class="segmentClass(segment, isTrendActive(column))"
                      :style="{ flexGrow: segmentWeight(segment), flexBasis: 0 }"
                    />
                  </div>
                </div>
                <span class="text-xs leading-none text-muted-foreground tabular-nums">
                  {{ formatDayLabel(column.date) }}
                </span>
              </button>
            </div>
            <p
              class="mt-3 text-center text-xs tabular-nums text-muted-foreground"
              data-id="user-center-promotion-day-detail"
            >
              {{ activeTrendLabel }}
            </p>
          </div>
        </section>
        <div class="flex flex-col gap-1 mt-2">
        <button
          type="button"
          class="flex w-full items-center gap-2 rounded-md px-1 py-2 text-start text-sm hover:bg-accent"
          :class="isCoarsePointer ? 'min-h-11' : ''"
          data-id="user-center-promotion-orders-entry"
          @click="onOpenOrders"
        >
          <span class="min-w-0 flex-1 truncate">
            {{ t('userCenter.promotionOrders', 'Referral orders') }}
          </span>
          <ChevronRight class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100" />
        </button>
        <button
          type="button"
          class="flex w-full items-center gap-2 rounded-md px-1 py-2 text-start text-sm hover:bg-accent"
          :class="isCoarsePointer ? 'min-h-11' : ''"
          data-id="user-center-promotion-settlement-entry"
          @click="onOpenSettlement"
        >
          <span class="min-w-0 flex-1 truncate">
            {{ t('userCenter.promotionSettlement', 'Payout details') }}
          </span>
          <ChevronRight class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100" />
        </button>
      </div>
      </template>
      <div class="mt-auto flex flex-col gap-4">
        <template v-if="isJoined">
          <input
            v-if="!defaultCode"
            v-model="inviterCode"
            type="text"
            maxlength="6"
            autocapitalize="characters"
            autocomplete="off"
            class="h-11 w-full rounded-md border bg-background px-3 text-base uppercase md:h-9 md:text-sm"
            :placeholder="t('userCenter.promotionInviterCode', 'Inviter code (optional)')"
            data-id="user-center-promotion-inviter-input"
          >
          <Button
            v-if="!defaultCode"
            type="button"
            class="w-full text-lg h-auto"
            :disabled="isJoining"
            data-id="user-center-promotion-join-button"
            @click="onJoin"
          >
            <LoaderCircle
              v-if="isJoining"
              class="size-4 animate-spin"
            />
            {{ t('userCenter.promotionJoin', 'Start referring') }}
          </Button>
          <p
            v-if="joinError && !defaultCode"
            class="text-sm text-destructive"
          >
            {{ joinError }}
          </p>
          <section
            v-if="featuredCode"
            class="flex items-center gap-2 rounded-xl border px-3 py-3"
            data-id="user-center-promotion-code"
          >
            <div class="min-w-0 flex-1">
              <p class="text-xs font-medium text-muted-foreground">
                {{ codeTitle(featuredCode) }}
              </p>
              <div class="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                <p
                  class="text-2xl font-semibold"
                  dir="ltr"
                  data-id="user-center-promotion-code-value"
                >
                  {{ featuredCode.code }}
                </p>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  class="shrink-0 px-1.5 text-muted-foreground"
                  data-id="user-center-promotion-copy"
                  :aria-label="t('userCenter.promotionCopy', 'Copy')"
                  @click="copyText(featuredCode.code || '')"
                >
                  <Copy class="size-3.5" />
                  {{ t('userCenter.promotionCopy', 'Copy') }}
                </Button>
              </div>
              <p class="mt-1 text-sm text-muted-foreground">
                {{ rateLabel(featuredCode) }}
              </p>
            </div>
            <PopoverRoot
              v-if="otherCodes.length"
              v-model:open="isOtherCodesOpen"
            >
              <PopoverTrigger as-child>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  class="shrink-0 text-muted-foreground"
                  data-id="user-center-promotion-other-codes"
                  :aria-label="t('userCenter.promotionOtherCodes', 'Other referral codes')"
                  :aria-expanded="isOtherCodesOpen"
                >
                  <ChevronDown class="size-4" />
                </Button>
              </PopoverTrigger>
              <PopoverPortal>
                <PopoverContent
                  align="end"
                  :side-offset="4"
                  class="z-[90] flex w-72 max-w-[min(18rem,calc(100vw-2rem))] flex-col gap-1 rounded-md border bg-popover p-2 text-popover-foreground shadow-md"
                  data-id="user-center-promotion-other-codes-menu"
                  @pointerdown.stop
                >
                  <article
                    v-for="item in otherCodes"
                    :key="item.code"
                    class="rounded-md px-2 py-2"
                  >
                    <p class="text-xs font-medium text-muted-foreground">
                      {{ codeTitle(item) }}
                    </p>
                    <div class="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <p class="text-lg font-semibold">
                        {{ item.code }}
                      </p>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        class="shrink-0 px-1.5 text-muted-foreground"
                        :aria-label="t('userCenter.promotionCopy', 'Copy')"
                        @click="copyText(item.code || '')"
                      >
                        <Copy class="size-3.5" />
                        {{ t('userCenter.promotionCopy', 'Copy') }}
                      </Button>
                    </div>
                    <p class="mt-1 text-sm text-muted-foreground">
                      {{ rateLabel(item) }}
                    </p>
                  </article>
                </PopoverContent>
              </PopoverPortal>
            </PopoverRoot>
          </section>
        </template>
        <button
          type="button"
          class="flex w-full items-center gap-2 rounded-md px-1 py-2 text-start text-sm hover:bg-accent"
          :class="isCoarsePointer ? 'min-h-11' : ''"
          data-id="user-center-promotion-rules-entry"
          @click="onOpenRules"
        >
          <span class="min-w-0 flex-1 truncate">
            {{ t('userCenter.promotionRules', 'Referral rules') }}
          </span>
          <ChevronRight class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100" />
        </button>
      </div>
    </div>
  </div>
</template>
