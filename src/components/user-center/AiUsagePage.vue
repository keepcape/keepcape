<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { LoaderCircle } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { useHomeShellStore, useWorkspaceStore } from '@/stores'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { canOfferShareReward } from '@/services/share/reward/shareTopup'
import { useShareReward } from '@/components/share/useShareReward'
import { useCurrentUser } from '@/components/user/useCurrentUser'
import {
  buildLast7Days,
  fetchTokenStatistics,
  formatTokenAmount,
  getAiQuotaStatus,
  refreshAvailableAiTokenCount,
  type DailyUsage,
} from '@/user-center/aiUsage'
import { resolveUserPlanTier } from '@/user-center/plans/planTypes'

const { t, language } = useLocale()
const workspace = useWorkspaceStore()
const homeShell = useHomeShellStore()
const { isShareRewardEligible, openShareReward, refreshShareRewardEligibility } = useShareReward(
  hasHostContext() ? getHostContext().apiClient : undefined,
  () => hasHostContext() && getHostContext().services.userSession.isLoggedIn(),
)
const currentUser = useCurrentUser(() =>
  hasHostContext() ? getHostContext().services.userSession : undefined,
)
const isLoggedIn = () => {
  currentUser.value
  return hasHostContext() && getHostContext().services.userSession.isLoggedIn()
}
const days = ref<DailyUsage[]>([])
const isLoading = ref(true)
const hasError = ref(false)
const hoveredDuration = ref('')
const selectedDuration = ref('')

const remaining = computed(() => currentUser.value?.availableAITokenCount)
const remainingLabel = computed(() => formatTokenAmount(remaining.value))
const quotaStatus = computed(() => getAiQuotaStatus(remaining.value))
const showQuotaAction = computed(
  () => quotaStatus.value === 'low' || quotaStatus.value === 'exhausted',
)
const planTier = computed(() => resolveUserPlanTier(currentUser.value))
const showJoinMembership = computed(() => showQuotaAction.value && planTier.value === 'none')
const showUpgradeMembership = computed(() => showQuotaAction.value && planTier.value === 'basic')
const showShareReward = computed(() =>
  canOfferShareReward(isLoggedIn(), quotaStatus.value === 'exhausted', isShareRewardEligible.value),
)
const hasUsage = computed(() => days.value.some((day) => day.tokens > 0))
const last7TotalLabel = computed(() =>
  formatTokenAmount(days.value.reduce((sum, day) => sum + day.tokens, 0)),
)
const maxTokens = computed(() => Math.max(0, ...days.value.map((day) => day.tokens)))
const isEmpty = computed(() => !isLoading.value && !hasError.value && !hasUsage.value)

const statusLabel = computed(() => {
  if (quotaStatus.value === 'exhausted') {
    return t('userCenter.aiQuotaExhausted', 'Official quota used up')
  }
  if (quotaStatus.value === 'low') {
    return t('userCenter.aiQuotaLow', 'Running low')
  }
  return t('userCenter.aiQuotaPlenty', 'Plenty remaining')
})

const activeDay = computed(() => {
  const key = hoveredDuration.value || selectedDuration.value
  return days.value.find((day) => day.duration === key) ?? days.value.at(-1)
})

const activeDayLabel = computed(() => {
  const day = activeDay.value
  if (!day) {
    return ''
  }
  return t('userCenter.aiUsageDayTokens', '{date} · {tokens}', {
    date: formatDayLabel(day.date),
    tokens: formatTokenAmount(day.tokens),
  })
})

const formatDayLabel = (date: Date) =>
  date.toLocaleDateString(language.value, { month: 'numeric', day: 'numeric' })

const barHeight = (day: DailyUsage) => {
  if (maxTokens.value <= 0 || day.tokens <= 0) {
    return '2px'
  }
  return `${Math.max(8, Math.round((day.tokens / maxTokens.value) * 100))}%`
}

const onSelectDay = (day: DailyUsage) => {
  selectedDuration.value = day.duration
}

const onConfigureKey = () => {
  workspace.openAiModelSettings()
}

const onJoinPlans = () => {
  homeShell.openPlans()
}

const onBuyTokens = () => {
  homeShell.openPlans('tokens')
}

watch(
  () => quotaStatus.value === 'exhausted' && isLoggedIn(),
  (shouldCheck) => {
    if (!shouldCheck) {
      return
    }
    void refreshShareRewardEligibility()
  },
  { immediate: true },
)

const load = async () => {
  isLoading.value = true
  hasError.value = false
  hoveredDuration.value = ''
  selectedDuration.value = ''
  try {
    if (!hasHostContext() || !getHostContext().apiClient) {
      days.value = buildLast7Days([])
      return
    }
    const host = getHostContext()
    const [statistics] = await Promise.all([
      fetchTokenStatistics(host.apiClient),
      refreshAvailableAiTokenCount(host.apiClient, host.account).catch(() => undefined),
    ])
    days.value = buildLast7Days(statistics)
    const latestUsed = [...days.value].reverse().find((day) => day.tokens > 0)
    selectedDuration.value = latestUsed?.duration ?? days.value.at(-1)?.duration ?? ''
  } catch {
    hasError.value = true
    days.value = []
  } finally {
    isLoading.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <div
    class="min-h-0 flex-1 overflow-y-auto px-4 py-4"
    :class="THIN_SCROLLBAR_CLASS"
    data-id="user-center-ai-usage-page"
  >
    <div class="mx-auto flex w-full max-w-xl flex-col gap-4">
      <section
        class="rounded-xl border px-3 py-4"
        data-id="user-center-ai-quota"
      >
        <p class="text-xs font-medium text-muted-foreground">
          {{ t('userCenter.aiQuotaRemaining', 'Remaining official quota') }}
        </p>
        <p
          class="mt-2 text-2xl font-semibold tabular-nums tracking-tight"
          :class="quotaStatus === 'exhausted' ? 'text-destructive' : ''"
          dir="ltr"
          data-id="user-center-ai-quota-amount"
        >
          {{ remainingLabel }}
        </p>
        <p
          v-if="quotaStatus !== 'plenty'"
          class="mt-1 text-xs"
          :class="quotaStatus === 'exhausted' ? 'text-destructive' : 'text-muted-foreground'"
          data-id="user-center-ai-quota-status"
        >
          {{ statusLabel }}
        </p>
        <Button
          type="button"
          size="xs"
          variant="outline"
          class="mt-3 px-2"
          data-id="user-center-ai-usage-buy-tokens"
          @click="onBuyTokens"
        >
          {{ t('userCenter.plansBuyTokens', 'Buy a token pack') }}
        </Button>
      </section>

      <section
        class="rounded-xl border px-3 py-4"
        data-id="user-center-ai-usage-trend"
      >
        <p class="text-xs font-medium text-muted-foreground">
          {{ t('userCenter.aiUsageLast7Days', 'Last 7 days') }}
        </p>
        <p
          v-if="!isLoading && !hasError"
          class="mt-2 text-lg font-semibold tabular-nums tracking-tight"
          dir="ltr"
          data-id="user-center-ai-usage-total"
        >
          {{ last7TotalLabel }}
        </p>
        <div
          v-if="isLoading"
          class="flex min-h-28 items-center justify-center text-sm text-muted-foreground"
          data-id="user-center-ai-usage-loading"
        >
          <LoaderCircle class="size-4 animate-spin" />
          <span class="ms-2">{{ t('userCenter.aiUsageLoading', 'Loading…') }}</span>
        </div>
        <p
          v-else-if="hasError"
          class="mt-6 text-sm text-muted-foreground"
          data-id="user-center-ai-usage-error"
        >
          {{ t('userCenter.aiUsageFailed', 'Could not load AI usage.') }}
        </p>
        <p
          v-else-if="isEmpty"
          class="mt-6 text-center text-sm text-muted-foreground"
          data-id="user-center-ai-usage-empty"
        >
          {{ t('userCenter.aiUsageEmpty', 'No official usage in the last 7 days.') }}
        </p>
        <div
          v-else
          class="mt-4"
          data-id="user-center-ai-usage-chart"
        >
          <div class="flex h-28 items-end gap-1.5">
            <button
              v-for="day in days"
              :key="day.duration"
              type="button"
              class="flex min-w-0 flex-1 flex-col items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              :data-id="`user-center-ai-usage-day-${day.duration}`"
              :title="formatTokenAmount(day.tokens)"
              @click="onSelectDay(day)"
              @mouseenter="hoveredDuration = day.duration"
              @mouseleave="hoveredDuration = ''"
            >
              <div class="flex h-24 w-full items-end justify-center">
                <div
                  class="w-full max-w-6 rounded-t-sm"
                  :class="
                    (hoveredDuration || selectedDuration) === day.duration
                      ? day.tokens > 0
                        ? 'bg-primary'
                        : 'bg-muted-foreground/40'
                      : day.tokens > 0
                        ? 'bg-primary/70'
                        : 'bg-muted'
                  "
                  :style="{ height: barHeight(day) }"
                />
              </div>
              <span class="text-xs leading-none text-muted-foreground tabular-nums">
                {{ formatDayLabel(day.date) }}
              </span>
            </button>
          </div>
          <p
            class="mt-3 text-center text-xs tabular-nums text-muted-foreground"
            data-id="user-center-ai-usage-day-detail"
          >
            {{ activeDayLabel }}
          </p>
        </div>
      </section>

      <p
        class="px-1 text-xs leading-5 text-muted-foreground"
        data-id="user-center-ai-usage-hint"
      >
        {{
          t(
            'userCenter.aiUsageOfficialHint',
            'Only official model usage is counted. Your own API key is not included.',
          )
        }}
      </p>

      <Button
        v-if="showJoinMembership"
        type="button"
        class="w-full"
        data-id="user-center-ai-usage-join-plan"
        @click="onJoinPlans"
      >
        {{ t('userCenter.plansJoinMembership', 'Join a plan') }}
      </Button>
      <Button
        v-if="showUpgradeMembership"
        type="button"
        class="w-full"
        data-id="user-center-ai-usage-upgrade-plan"
        @click="onJoinPlans"
      >
        {{ t('userCenter.plansJoinMembership', 'Join a plan') }}
      </Button>
      <Button
        v-if="showShareReward"
        type="button"
        variant="outline"
        class="w-full"
        data-id="user-center-ai-usage-share-reward"
        @click="openShareReward"
      >
        {{ t('shareReward.cta', 'Share to get 1M tokens') }}
      </Button>
      <Button
        v-if="quotaStatus === 'exhausted'"
        type="button"
        class="w-full"
        :variant="showQuotaAction ? 'outline' : 'default'"
        data-id="user-center-ai-usage-configure-key"
        @click="onConfigureKey"
      >
        {{ t('reader.aiAccessConfigureKey', 'Configure your own key') }}
      </Button>
    </div>
  </div>
</template>
