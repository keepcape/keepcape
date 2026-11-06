<script setup lang="ts">
import { computed } from 'vue'
import { ChevronRight } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import { currentUser } from '@/user'
import { getPlanTitleText, resolveVisibleServiceKind } from './planTypes'
import { formatPlanExpiry, readPlanStatus } from './planStatus'

withDefaults(
  defineProps<{
    clickable?: boolean
  }>(),
  { clickable: false },
)

const emit = defineEmits<{
  click: [event: MouseEvent]
  buyTokens: []
}>()

const { t, language } = useLocale()
const status = computed(() => readPlanStatus(currentUser.value))

const title = computed(() => {
  const resolved = getPlanTitleText(status.value.tier, currentUser.value)
  if ('custom' in resolved) {
    return resolved.custom
  }
  return t(resolved.key, resolved.fallback)
})

const serviceKindLabel = computed(() => {
  const kind = resolveVisibleServiceKind(currentUser.value)
  if (kind === 'pro') {
    return t('userCenter.planPro', 'Pro')
  }
  if (kind === 'basic') {
    return t('userCenter.planBasic', 'Basic')
  }
  return ''
})

const expiryLabel = computed(() => {
  if (!status.value.hasSubscription) {
    return ''
  }
  const date = formatPlanExpiry(currentUser.value, language.value)
  if (!date) {
    return ''
  }
  return t('userCenter.plansExpiresOn', 'Valid until {date}', { date })
})

const arrowLabel = computed(() =>
  status.value.hasSubscription
    ? t('userCenter.plansManage', 'Manage plans')
    : t('userCenter.plansOpen', 'View plans'),
)

const onArrowClick = (event: MouseEvent) => {
  emit('click', event)
}

const buyButtonClass = computed(() =>
  status.value.isBuyHighlighted
    ? 'border-0 bg-brand-primary text-brand-primary-foreground shadow-none hover:bg-brand-primary/90 hover:text-brand-primary-foreground'
    : 'border-0 bg-muted text-muted-foreground shadow-none hover:bg-brand-primary/15 hover:text-brand-primary',
)

const onBuyTokens = () => {
  emit('buyTokens')
}
</script>

<template>
  <section
    class="w-full rounded-xl border px-3 py-3 text-start"
    data-id="user-center-membership"
  >
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0 flex-1">
        <p class="text-xs font-medium text-muted-foreground min-h-5">
          {{ t('userCenter.plansCurrent', 'Current plan') }}
        </p>
        <p
          class="relative mt-1 inline-block max-w-full text-base font-medium"
          data-id="user-center-plan-title"
        >
          {{ title }}
          <span
            v-if="serviceKindLabel"
            class="absolute -top-1 start-full ms-0.5 whitespace-nowrap rounded-md bg-amber-400/20 px-1.5 py-px text-xs font-normal leading-none text-amber-900/80 dark:bg-amber-300/15 dark:text-amber-100"
            data-id="user-center-plan-kind"
          >
            {{ serviceKindLabel }}
          </span>
        </p>
        <p
          v-if="expiryLabel"
          class="mt-1 text-xs text-muted-foreground"
          data-id="user-center-plan-expiry"
        >
          {{ expiryLabel }}
        </p>
      </div>
      <!-- <button
        v-if="clickable"
        type="button"
        class="-me-1 -mt-1 rounded-md p-1 text-muted-foreground hover:bg-accent"
        :aria-label="arrowLabel"
        data-id="user-center-plan-open"
        @click="onArrowClick"
      >
        <ChevronRight class="size-4 rtl:-scale-x-100" />
      </button> -->
    </div>
    <dl class="mt-3 flex flex-col gap-2 text-xs">
      <div
        v-if="status.storageLabel"
        class="flex items-center justify-between gap-3"
        data-id="user-center-plan-storage"
      >
        <dt class="shrink-0 text-muted-foreground">
          {{ t('userCenter.cloudStorage', 'Cloud storage') }}
        </dt>
        <dd class="min-w-0 truncate text-end tabular-nums" dir="ltr">
          {{ status.storageLabel }}
        </dd>
      </div>
      <div
        class="flex items-center justify-between gap-3"
        data-id="user-center-plan-tokens"
      >
        <dt class="shrink-0 text-muted-foreground">
          {{ t('userCenter.aiQuotaRemaining', 'Remaining AI quota') }}
        </dt>
        <dd class="flex min-w-0 items-center justify-end gap-2">
          <span
            v-if="status.tokenLabel"
            class="min-w-0 truncate text-end tabular-nums"
            dir="ltr"
          >
            {{
              t('userCenter.aiUsageRemainingAmount', '{amount} left', {
                amount: status.tokenLabel,
              })
            }}
          </span>
          <Button
            type="button"
            size="xs"
            variant="secondary"
            :class="buyButtonClass"
            data-id="user-center-plan-buy-tokens"
            @click="onBuyTokens"
          >
            {{ t('userCenter.plansBuy', 'Buy') }}
          </Button>
        </dd>
      </div>
    </dl>
  </section>
</template>
