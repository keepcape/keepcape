<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import type { AiAccessChoiceMode } from '@/stores'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useCurrentUser } from '@/components/user/useCurrentUser'
import { resolveUserPlanTier } from '@/user-center/plans/planTypes'

const props = withDefaults(
  defineProps<{
    mode?: AiAccessChoiceMode
    showShareReward?: boolean
  }>(),
  { mode: 'need-login', showShareReward: false },
)

const emit = defineEmits<{
  close: []
  configureKey: []
  login: []
  joinBasic: []
  upgradePro: []
  buyTokens: []
  shareReward: []
}>()

const { t } = useLocale()
const currentUser = useCurrentUser(() =>
  hasHostContext() ? getHostContext().services.userSession : undefined,
)
const isLoggedIn = () => {
  currentUser.value
  return hasHostContext() && getHostContext().services.userSession.isLoggedIn()
}
const isQuotaMenuOpen = ref(false)
const isQuota = computed(() => props.mode === 'quota' && loggedIn.value)
const loggedIn = computed(() => isLoggedIn())
const tier = computed(() => resolveUserPlanTier(currentUser.value))
const showQuotaActions = computed(() => isQuota.value && loggedIn.value)
const showBuyTokens = computed(() => showQuotaActions.value)
const showJoinMembership = computed(() => showQuotaActions.value && tier.value === 'none')
const showUpgradeMembership = computed(() => showQuotaActions.value && tier.value === 'basic')
const showShareRewardAction = computed(() => props.showShareReward && isQuota.value)
const hasQuotaMenu = computed(
  () => showJoinMembership.value || showUpgradeMembership.value || showShareRewardAction.value,
)
const showLogin = computed(() => !showQuotaActions.value)
const closeQuotaMenu = () => {
  isQuotaMenuOpen.value = false
}
const toggleQuotaMenu = () => {
  isQuotaMenuOpen.value = !isQuotaMenuOpen.value
}
const chooseJoinBasic = () => {
  closeQuotaMenu()
  emit('joinBasic')
}
const chooseUpgradePro = () => {
  closeQuotaMenu()
  emit('upgradePro')
}
const chooseShareReward = () => {
  closeQuotaMenu()
  emit('shareReward')
}
const quotaAction = computed(() => {
  if (!showQuotaActions.value) {
    return 'login'
  }
  if (showJoinMembership.value) {
    return 'joinAndBuy'
  }
  if (showUpgradeMembership.value) {
    return 'upgradeAndBuy'
  }
  return 'buyTokens'
})
const title = computed(() =>
  isQuota.value
    ? t('reader.aiQuotaTitle', 'Official quota is used up')
    : t('reader.aiAccessTitle', 'Explain, translate, and ask'),
)
const description = computed(() => {
  if (!isQuota.value) {
    return t(
      'reader.aiAccessChoice',
      'These features need a model. Sign in to use the official model, or configure your own key.',
    )
  }
  if (showJoinMembership.value) {
    return t(
      'reader.aiQuotaJoinBasic',
      'Explain, translate, and ask are unavailable for now. Join a plan, buy a token pack, or configure your own key.',
    )
  }
  if (showUpgradeMembership.value) {
    return t(
      'reader.aiQuotaUpgradeAndBuy',
      'Explain, translate, and ask are unavailable for now. Join a plan, buy a token pack, or configure your own key.',
    )
  }
  if (showBuyTokens.value) {
    return t(
      'reader.aiQuotaBuyTokens',
      'Explain, translate, and ask are unavailable for now. Buy a token pack, or configure your own key.',
    )
  }
  return t(
    'reader.aiQuotaChoice',
    'Explain, translate, and ask are unavailable for now. Configure your own key, or buy more quota.',
  )
})
</script>

<template>
  <div
    class="relative flex w-[min(360px,94vw)] flex-col rounded-xl border border-border bg-popover text-popover-foreground shadow-lg"
    data-ai-type
    data-id="ai-access-choice"
    :data-mode="mode"
    :data-action="quotaAction"
    @pointerdown.stop="closeQuotaMenu"
  >
    <header class="flex h-11 shrink-0 items-center gap-1 border-b px-3">
      <div class="min-w-0 flex-1 truncate px-2 text-sm font-medium">
        {{ title }}
      </div>
      <Button type="button" size="icon-sm" variant="ghost" @click="emit('close')">
        <X class="size-4" />
      </Button>
    </header>
    <div class="flex flex-col gap-4 px-5 py-4">
      <p class="text-sm text-muted-foreground">
        {{ description }}
      </p>
      <div class="flex flex-col gap-2">
        <div
          v-if="showBuyTokens"
          class="relative flex w-full"
        >
          <Button
            type="button"
            class="h-11 min-w-0 flex-1 overflow-hidden"
            :class="hasQuotaMenu ? 'rounded-e-none' : ''"
            data-id="ai-access-buy-tokens"
            @click="emit('buyTokens')"
          >
            <span class="min-w-0 truncate" :title="t('userCenter.plansBuyTokens', 'Buy a token pack')">
              {{ t('userCenter.plansBuyTokens', 'Buy a token pack') }}
            </span>
          </Button>
          <div
            v-if="hasQuotaMenu"
            class="flex"
            @pointerdown.stop
          >
            <Button
              type="button"
              class="h-11 rounded-s-none border-s border-primary-foreground/25 px-3"
              data-id="ai-access-quota-menu"
              :aria-expanded="isQuotaMenuOpen"
              :aria-label="t('reader.more', 'More')"
              @click="toggleQuotaMenu"
            >
              <ChevronDown
                class="size-4 transition-transform"
                :class="isQuotaMenuOpen ? 'rotate-180' : ''"
              />
            </Button>
          </div>
          <div
            v-if="isQuotaMenuOpen"
            class="absolute inset-x-0 top-full z-10 mt-1 flex flex-col gap-0.5 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
            data-id="ai-access-quota-menu-panel"
            @pointerdown.stop
          >
            <button
              v-if="showJoinMembership"
              type="button"
              class="flex h-9 w-full min-w-0 items-center rounded-sm px-2.5 text-start text-sm hover:bg-accent"
              data-id="ai-access-join-basic"
              @click="chooseJoinBasic"
            >
              <span class="min-w-0 truncate" :title="t('userCenter.plansJoinMembership', 'Join a plan')">
                {{ t('userCenter.plansJoinMembership', 'Join a plan') }}
              </span>
            </button>
            <button
              v-if="showUpgradeMembership"
              type="button"
              class="flex h-9 w-full min-w-0 items-center rounded-sm px-2.5 text-start text-sm hover:bg-accent"
              data-id="ai-access-upgrade-pro"
              @click="chooseUpgradePro"
            >
              <span class="min-w-0 truncate" :title="t('userCenter.plansJoinMembership', 'Join a plan')">
                {{ t('userCenter.plansJoinMembership', 'Join a plan') }}
              </span>
            </button>
            <button
              v-if="showShareRewardAction"
              type="button"
              class="flex h-9 w-full min-w-0 items-center rounded-sm px-2.5 text-start text-sm hover:bg-accent"
              data-id="ai-access-share-reward"
              @click="chooseShareReward"
            >
              <span class="min-w-0 truncate" :title="t('shareReward.cta', 'Share to get 1M tokens')">
                {{ t('shareReward.cta', 'Share to get 1M tokens') }}
              </span>
            </button>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          class="h-11 w-full min-w-0 overflow-hidden"
          data-id="ai-access-configure-key"
          @click="emit('configureKey')"
        >
          <span class="min-w-0 truncate" :title="t('reader.aiAccessConfigureKey', 'Configure your own key')">
            {{ t('reader.aiAccessConfigureKey', 'Configure your own key') }}
          </span>
        </Button>
        <Button
          v-if="showLogin"
          type="button"
          class="h-11 w-full min-w-0 overflow-hidden"
          data-id="ai-access-login-official"
          @click="emit('login')"
        >
          <span class="min-w-0 truncate" :title="t('reader.aiAccessLoginOfficial', 'Try the official model')">
            {{ t('reader.aiAccessLoginOfficial', 'Try the official model') }}
          </span>
        </Button>
      </div>
    </div>
  </div>
</template>
