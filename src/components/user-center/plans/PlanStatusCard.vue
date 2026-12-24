<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { LoaderCircle, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useAdaptiveChrome } from '@/composables'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useCurrentUser } from '@/components/user/useCurrentUser'
import { useLocale } from '@/i18n'
import { useNotifier } from '@/notifier/useNotifier'
import { useHomeShellStore } from '@/stores'
// import { formatTokenAmount } from '../aiUsage'
import { redeemCoupon } from '@/user-center/plans/redeemCoupon'
import { getPlanTitleText } from '@/user-center/plans/planTypes'
import { formatPlanExpiry, readPlanStatus } from '@/user-center/plans/planStatus'

withDefaults(
  defineProps<{
    clickable?: boolean
  }>(),
  { clickable: false },
)

defineEmits<{
  click: [event: MouseEvent]
  buyTokens: []
}>()

const { t, language } = useLocale()
const currentUser = useCurrentUser(() =>
  hasHostContext() ? getHostContext().services.userSession : undefined,
)
const isLoggedIn = () => {
  currentUser.value
  return hasHostContext() && getHostContext().services.userSession.isLoggedIn()
}
const homeShell = useHomeShellStore()
const { isCoarsePointer } = useAdaptiveChrome()
const isSignedIn = computed(() => isLoggedIn())
const status = computed(() => readPlanStatus(currentUser.value))
const isRedeemOpen = ref(false)
const isRedeeming = ref(false)
const redeemCode = ref('')
const redeemError = ref('')
const redeemInputRef = ref<HTMLInputElement>()

const title = computed(() => {
  const resolved = getPlanTitleText(status.value.tier, currentUser.value)
  if ('custom' in resolved) {
    return resolved.custom
  }
  return t(resolved.key, resolved.fallback)
})

const serviceKindLabel = computed(() => {
  if (status.value.tier === 'pro') {
    return t('userCenter.planPro', 'Pro')
  }
  if (status.value.tier === 'basic') {
    return t('userCenter.planBadgeStandard', 'Standard')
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

// const tokenAmountLabel = computed(() => {
//   if (status.value.tokenLabel) {
//     return status.value.tokenLabel
//   }
//   if (!isSignedIn.value) {
//     return formatTokenAmount(0)
//   }
//   return ''
// })
// const isBuyHighlighted = computed(() => !isSignedIn.value || status.value.isBuyHighlighted)
// const buyButtonClass = computed(() =>
//   isBuyHighlighted.value
//     ? 'border-0 bg-brand-primary text-brand-primary-foreground shadow-none hover:bg-brand-primary/90 hover:text-brand-primary-foreground'
//     : 'border-0 bg-muted text-muted-foreground shadow-none hover:bg-brand-primary/15 hover:text-brand-primary',
// )
//
// const onBuyTokens = () => {
//   emit('buyTokens')
// }

const onOpenRedeem = async () => {
  if (!isSignedIn.value) {
    homeShell.openLogin()
    return
  }
  isRedeemOpen.value = true
  redeemError.value = ''
  await nextTick()
  redeemInputRef.value?.focus()
}

const closeRedeem = () => {
  isRedeemOpen.value = false
  redeemCode.value = ''
  redeemError.value = ''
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
    useNotifier().success(t('userCenter.plansRedeemSuccess', 'Redeemed'))
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    redeemError.value = redeemErrorText(message)
  } finally {
    isRedeeming.value = false
  }
}
</script>

<template>
  <section
    class="w-full rounded-xl border border-border/30 px-3 py-3 text-start bg-brand-primary/5"
    data-id="user-center-membership"
  >
    <div class="min-w-0">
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
          class="absolute -top-1 start-full ms-0.5 whitespace-nowrap rounded-md bg-amber-400/20 px-1.5 py-1 text-xs font-normal leading-none text-amber-900/80 dark:bg-amber-300/15 dark:text-amber-100"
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
    <!--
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
            v-if="tokenAmountLabel"
            class="min-w-0 truncate text-end tabular-nums"
            dir="ltr"
          >
            {{
              t('userCenter.aiUsageRemainingAmount', '{amount} left', {
                amount: tokenAmountLabel,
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
    -->
    <button
      v-if="!isRedeemOpen"
      type="button"
      class="mt-3 pe-1 text-start text-sm text-muted-foreground hover:text-foreground"
      :class="isCoarsePointer ? 'min-h-11' : ''"
      data-id="user-center-plans-redeem-toggle"
      @click="onOpenRedeem"
    >
      {{ t('userCenter.plansRedeemCode', 'Redeem code') }}
    </button>
    <form
      v-else
      class="mt-3 flex flex-col gap-2"
      data-id="user-center-plans-redeem-form"
      @submit.prevent="onRedeem"
    >
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="flex size-9 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-40"
          :disabled="isRedeeming"
          :aria-label="t('reader.close', 'Close')"
          data-id="user-center-plans-redeem-close"
          @click="closeRedeem"
        >
          <X class="size-4" />
        </button>
        <input
          ref="redeemInputRef"
          v-model="redeemCode"
          type="text"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          class="h-10 min-w-0 flex-1 rounded-md border bg-background px-3 text-base md:h-9 md:text-sm"
          :placeholder="t('userCenter.plansRedeemPlaceholder', 'Enter a redeem code')"
          data-id="user-center-plans-redeem-input"
        >
        <Button
          type="submit"
          class="h-10 shrink-0 md:h-9"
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
</template>
