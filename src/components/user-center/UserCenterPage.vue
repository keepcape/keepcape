<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowLeft, Sparkles, Camera, ChevronRight, Cloud, ExternalLink, LoaderCircle, LogOut, Mail, Megaphone, RotateCcw, Settings, ShoppingBag, Crown , Trash2, UserRound, UserRoundPen } from '@lucide/vue'
import { formatFileSize } from '@foxycape/core/kernal/common/data'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { Button } from '@/components/ui/button'
import { useUiTextDirection } from '@/components/reader-chrome/textDirection'
import { resolveOverlayRoot, useAdaptiveChrome, useAppWindowControls, useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { useCloudSyncHealth } from '@/components/cloud/useCloudSyncHealth'
import { useCurrentUser } from '@/components/user/useCurrentUser'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useHomeShellStore } from '@/stores'
import type { UserCenterSection } from '@/app-shell/types'
import {
  isAccountChildSection,
  isPromotionChildSection,
  userSectionTitles,
} from '@/user-center/userSectionNav'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import AppWindowCaptionInset from '@/components/window/AppWindowCaptionInset.vue'
import { useWindowDrag } from '@/window/windowDrag'
import PlanStatusCard from './plans/PlanStatusCard.vue'
import { useCheckoutStore } from '@/stores/useCheckoutStore'
import ChangeNicknameDialog from './ChangeNicknameDialog.vue'
import BindEmailDialog from './BindEmailDialog.vue'
import AvatarCropDialog from './AvatarCropDialog.vue'
import CloudSyncSettings from '@/components/cloud/CloudSyncSettings.vue'
import ChangelogPage from '@/components/updater/ChangelogPage.vue'
import FeedbackPage from './FeedbackPage.vue'
import HelpSection from './help/HelpSection.vue'
import OrdersPage from './OrdersPage.vue'
import PromotionPage from './referrals/PromotionPage.vue'
import PromotionOrdersPage from './referrals/PromotionOrdersPage.vue'
import PromotionRules from './referrals/PromotionRules.vue'
import PromotionSettlementPage from './referrals/PromotionSettlementPage.vue'
import AiUsagePage from './AiUsagePage.vue'
import CheckoutPage from './plans/CheckoutPage.vue'
import PlansPage from './plans/PlansPage.vue'
import TokenPacksPurchase from './plans/TokenPacksPurchase.vue'
import { useNotifier } from '@/notifier/useNotifier'
import { prepareAvatarImage } from '@/user-center/prepareAvatarImage'
import { formatTokenAmount } from '@/user-center/aiUsage'
import { isPaidPlanTier, resolveUserPlanTier } from '@/user-center/plans/planTypes'
import { legalDocHrefs } from '@/user-center/legalDocHrefs'

const props = withDefaults(
  defineProps<{
    embedded?: boolean
    scope?: 'account' | 'settings'
    historyActive?: boolean
  }>(),
  {
    embedded: false,
    scope: 'account',
    historyActive: true,
  },
)

const { t, language } = useLocale()
const homeShell = useHomeShellStore()
const checkout = useCheckoutStore()
const { isCoarsePointer } = useAdaptiveChrome()
const { onCaptionDoubleClick, captionHostDir } = useAppWindowControls(
  hasHostContext()
    ? { appWindow: getHostContext().appWindow, device: getHostContext().device }
    : undefined,
)
const uiDir = useUiTextDirection()
const { dragAttrs, noDragAttrs } = useWindowDrag()
const confirmLogout = ref(false)
const logoutMaskRef = ref<HTMLButtonElement | null>(null)
const showNicknameDialog = ref(false)
const showEmailDialog = ref(false)
const isTokenPacksOpen = ref(false)
const isUploadingAvatar = ref(false)
const avatarInputRef = ref<HTMLInputElement>()
const avatarCropFile = ref<File | null>(null)
const isAvatarCropOpen = computed(() => avatarCropFile.value != null)

const legalHrefs = computed(() => legalDocHrefs(language.value))

const onOpenLegalDoc = (href: string) => {
  if (!hasHostContext()) {
    window.open(href, '_blank', 'noopener,noreferrer')
    return
  }
  void getHostContext().urlOpener.openUrl(href)
}

const section = computed(() =>
  props.scope === 'settings' ? homeShell.settingsSection : homeShell.accountSection,
)
const accountHistoryOn = computed(
  () => props.scope === 'account' && props.historyActive && homeShell.isAccountSurfaceActive,
)

const title = computed(() => {
  const current = section.value
  if (!current) {
    return ''
  }
  const item = userSectionTitles[current]
  return t(item.key, item.fallback)
})

const currentUser = useCurrentUser(() =>
  hasHostContext() ? getHostContext().services.userSession : undefined,
)
const checkIsLoggedIn = () => {
  currentUser.value
  return hasHostContext() && getHostContext().services.userSession.isLoggedIn()
}
const isLoggedIn = computed(() => checkIsLoggedIn())

const displayName = computed(() => {
  const user = currentUser.value
  return user?.nickName?.trim() || user?.email?.trim() || t('userCenter.account', 'Signed in')
})

const avatarLetter = computed(() => {
  const name = displayName.value.trim()
  return name ? name.slice(0, 1).toUpperCase() : '?'
})

const boundEmail = computed(() => currentUser.value?.email?.trim() || '')
const emailRowLabel = computed(() =>
  boundEmail.value || t('userCenter.bindEmail', 'Bind email'),
)
const nicknameRowLabel = computed(() =>
  currentUser.value?.nickName?.trim() || t('userCenter.nicknameUnset', 'Not set'),
)

const isAccountHub = computed(
  () => props.scope === 'account' && (section.value === 'account' || section.value == null),
)
const isAccountSettings = computed(() => section.value === 'accountSettings')
const isPromotion = computed(() => section.value === 'promotion')
const isPromotionOrders = computed(() => section.value === 'promotionOrders')
const isPromotionRules = computed(() => section.value === 'promotionRules')
const isPromotionSettlement = computed(() => section.value === 'promotionSettlement')
const isPromotionSection = computed(
  () => isPromotion.value || isPromotionOrders.value || isPromotionRules.value || isPromotionSettlement.value,
)
const leafLayerClass = 'home-pane-fill absolute inset-0 z-10 min-h-0 w-full'
const stackLayerClass = 'home-pane-fill absolute inset-0 z-10 flex min-h-0 w-full flex-col'
const isLegal = computed(() => section.value === 'legal')
const isSyncSettings = computed(() => section.value === 'syncSettings')
const isFeedback = computed(() => section.value === 'feedback')
const isChangelog = computed(() => section.value === 'changelog')
const isHelp = computed(() => section.value === 'help')
const isOrders = computed(() => section.value === 'orders')
const isPlans = computed(() => section.value === 'plans')
const isCheckout = computed(() => section.value === 'checkout')
const isPlansStack = computed(() => isPlans.value || isCheckout.value)
const isAiUsage = computed(() => section.value === 'aiUsage')

const aiUsageRemainingLabel = computed(() => {
  const count = currentUser.value?.availableAITokenCount
  if (count == null || !Number.isFinite(count)) {
    return ''
  }
  return t('userCenter.aiUsageRemainingAmount', '{amount} left', {
    amount: formatTokenAmount(count),
  })
})

const officialUsageLabel = computed(() => {
  const user = currentUser.value
  if (!isLoggedIn.value || !user) {
    return ''
  }
  const used = user.currentFileLength
  const total = user.maxFileLength
  if (!Number.isFinite(used) || !Number.isFinite(total) || total <= 0) {
    return ''
  }
  return `${formatFileSize(used)} / ${formatFileSize(total)}`
})

const isOfficialStorageFull = computed(() => {
  const user = currentUser.value
  if (!user) {
    return false
  }
  return user.currentFileLength > user.maxFileLength
})

const isCloudSyncEnabled = computed(
  () =>
    currentUser.value?.enableCloudDataSync === true &&
    isPaidPlanTier(resolveUserPlanTier(currentUser.value)),
)
const { health, iconClass } = useCloudSyncHealth(
  hasHostContext()
    ? {
        cloudSynchronizer: getHostContext().cloudSynchronizer,
        cloudSyncSettings: getHostContext().cloudSyncSettings,
        settings: getHostContext().settings,
        events: getHostContext().events,
        getCurrentUser: () => getHostContext().services.userSession.getCurrentUser(),
        subscribeCurrentUser: (listener) => getHostContext().services.userSession.subscribe(listener),
      }
    : undefined,
)

const syncButtonDetail = computed(() => {
  if (!isLoggedIn.value || !isCloudSyncEnabled.value) {
    return ''
  }
  if (health.value === 'error') {
    return t('userCenter.syncFailedShort', 'Sync failed')
  }
  return officialUsageLabel.value
})

const contentClass = 'mx-auto w-full max-w-xl flex flex-col gap-1'
const actionGroupClass = 'mt-5 gap-1 flex w-full flex-col overflow-hidden rounded-xl bg-foreground/[0.02] [&>*:first-child]:pt-4 [&>*:last-child]:pb-4 [&>*]:min-h-12'
const dividedGroupClass = 'mt-5 flex w-full flex-col overflow-hidden rounded-xl bg-foreground/[0.02] divide-y divide-border/30 [&>*:first-child]:pt-4 [&>*:last-child]:pb-4 [&>*]:min-h-12'

const canRestorePurchases = computed(() =>
  hasHostContext() ? getHostContext().services.restorePurchases.canRestore() : false,
)
const isRestoringPurchases = ref(false)

const onRestorePurchases = async () => {
  if (!checkIsLoggedIn()) {
    homeShell.openLogin()
    return
  }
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

const rowClass = computed(
  () =>
    `flex w-full items-center gap-3 rounded-md px-3 py-2 text-start text-sm hover:bg-accent ${
      isCoarsePointer.value ? 'min-h-11' : ''
    }`,
)

const closeConfirmLogout = () => {
  confirmLogout.value = false
}

const isLogoutMaskEvent = (event: Event) => {
  const original =
    event instanceof CustomEvent
      ? ((event.detail as { originalEvent?: Event } | undefined)?.originalEvent ?? event)
      : event
  const target = original.target
  return target instanceof Node && !!logoutMaskRef.value && logoutMaskRef.value.contains(target)
}

const onLogoutPointerDownOutside = (event: Event) => {
  if (isLogoutMaskEvent(event)) {
    event.preventDefault()
  }
}

const resetDialogs = () => {
  confirmLogout.value = false
  showNicknameDialog.value = false
  showEmailDialog.value = false
  isTokenPacksOpen.value = false
  avatarCropFile.value = null
}

useHistoryLayer(
  () => accountHistoryOn.value && isAccountChildSection(section.value),
  () => {
    if (section.value === 'checkout') {
      checkout.closeCheckout(hasHostContext() ? getHostContext().services.checkout : undefined)
    }
    if (accountHistoryOn.value && isAccountChildSection(section.value)) {
      homeShell.openUserSection('account')
    }
  },
)
useHistoryLayer(
  () => accountHistoryOn.value && section.value === 'checkout',
  () => checkout.closeCheckout(hasHostContext() ? getHostContext().services.checkout : undefined),
)
useHistoryLayer(
  () => accountHistoryOn.value && isPromotionChildSection(section.value),
  () => {
    if (isPromotionChildSection(section.value)) {
      homeShell.openUserSection('promotion')
    }
  },
)

useHistoryLayer(confirmLogout, closeConfirmLogout)
useHistoryLayer(showNicknameDialog, () => {
  showNicknameDialog.value = false
})
useHistoryLayer(showEmailDialog, () => {
  showEmailDialog.value = false
})
useHistoryLayer(isTokenPacksOpen, () => {
  isTokenPacksOpen.value = false
})
useHistoryLayer(isAvatarCropOpen, () => {
  avatarCropFile.value = null
})

onMounted(() => {
  if (props.scope !== 'account') {
    return
  }
  homeShell.registerAccountRetreat(onBack)
})

onBeforeUnmount(() => {
  if (props.scope !== 'account') {
    return
  }
  homeShell.registerAccountRetreat(null)
})

const onBuyTokens = () => {
  isTokenPacksOpen.value = true
}

const onBack = () => {
  resetDialogs()
  if (section.value === 'checkout') {
    checkout.closeCheckout(hasHostContext() ? getHostContext().services.checkout : undefined)
    return
  }
  if (isPromotionChildSection(section.value)) {
    homeShell.openUserSection('promotion')
    return
  }
  if (isAccountChildSection(section.value)) {
    homeShell.openUserSection('account')
    return
  }
  if (props.scope === 'settings') {
    homeShell.closeSettingsSection()
    return
  }
  homeShell.closeAccountDrawer()
}

defineExpose({
  retreat: onBack,
})

const sectionsRequiringLogin = new Set<UserCenterSection>([
  'accountSettings',
  'promotion',
  'orders',
  'aiUsage',
])

const onOpenChild = (next: UserCenterSection) => {
  resetDialogs()
  if (!checkIsLoggedIn() && sectionsRequiringLogin.has(next)) {
    homeShell.openLogin()
    return
  }
  homeShell.openUserSection(next)
}

const onLogout = async () => {
  confirmLogout.value = false
  if (!hasHostContext()) {
    return
  }
  await getHostContext().passport.logout()
  window.location.reload()
}

const onPickAvatar = () => {
  if (isUploadingAvatar.value) {
    return
  }
  avatarInputRef.value?.click()
}

const onAvatarSelected = (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) {
    return
  }
  const notifier = useNotifier()
  if (!file.type.startsWith('image/')) {
    notifier.info(t('userCenter.avatarInvalidType', 'Please choose an image file'))
    return
  }
  if (file.size > 5 * 1024 * 1024) {
    notifier.info(t('userCenter.avatarTooLarge', 'Avatar must be 5 MB or smaller'))
    return
  }
  avatarCropFile.value = file
}

const onAvatarCropped = async (blob: Blob) => {
  const source = avatarCropFile.value
  avatarCropFile.value = null
  if (!source || !hasHostContext()) {
    return
  }
  isUploadingAvatar.value = true
  const notifier = useNotifier()
  try {
    const host = getHostContext()
    const prepared = await prepareAvatarImage(blob, host.globalWorker, source.name)
    const uploadResult = await host.oss.upload(prepared.fileName, prepared.blob, 'avatar')
    const userFace = uploadResult.data?.fileCdnUrl || uploadResult.data?.fileUrl
    if (!uploadResult.success || !userFace) {
      notifier.error(
        uploadResult.description ?? t('userCenter.avatarUploadFailed', 'Could not update avatar'),
      )
      return
    }
    const result = await getHostContext().account.updateProfile({ userFace })
    if (!result.success) {
      notifier.error(result.message ?? t('userCenter.avatarUploadFailed', 'Could not update avatar'))
      return
    }
    notifier.success(t('userCenter.avatarSaved', 'Avatar updated'))
  } catch {
    notifier.error(t('userCenter.avatarUploadFailed', 'Could not update avatar'))
  } finally {
    isUploadingAvatar.value = false
  }
}
</script>

<template>
  <div
    class="flex h-full min-h-0 w-full flex-col overflow-hidden"
    :class="props.embedded ? '' : 'bg-background pt-safe-t'"
    data-id="user-center-page"
  >
    <header
      v-if="!props.embedded"
      class="flex h-11 shrink-0 items-center gap-2 border-b" v-bind="dragAttrs"
      :dir="captionHostDir"
      @dblclick="onCaptionDoubleClick"
    >
      <AppWindowCaptionInset :visible="!homeShell.isWide || !homeShell.isRailPinned" />
      <div class="flex min-w-0 flex-1 items-center gap-2 ps-3" :dir="uiDir" v-bind="noDragAttrs">
        <Button
          type="button"
          :size="isCoarsePointer ? 'icon' : 'icon-sm'"
          :class="isCoarsePointer ? 'min-h-11 min-w-11' : ''"
          variant="ghost"
          data-id="user-center-back"
          :title="t('userCenter.back', 'Back')"
          @click="onBack"
        >
          <ArrowLeft class="rtl:-scale-x-100" />
        </Button>
        <h2 class="min-w-0 truncate text-sm font-medium">
          {{ title }}
        </h2>
      </div>
    </header>

    <div class="relative min-h-0 flex-1">
    <div
      v-if="props.scope === 'account'"
      v-show="isAccountHub"
      class="absolute inset-0 overflow-y-auto px-4 pt-8 pb-8"
      :class="THIN_SCROLLBAR_CLASS"
      data-id="user-center-account"
    >
      <div :class="contentClass">
      <div class="flex flex-col items-center text-center">
        <div class="relative size-20">
          <img
            v-if="isLoggedIn && currentUser?.userFace"
            class="size-20 rounded-full object-cover"
            :src="currentUser.userFace"
            alt=""
            data-id="user-center-avatar"
          >
          <span
            v-else
            class="flex size-20 items-center justify-center rounded-full bg-primary/10 text-2xl font-medium text-primary"
            data-id="user-center-avatar"
          >
            <UserRound
              v-if="!isLoggedIn"
              class="size-8"
              data-id="user-center-avatar-guest"
            />
            <template v-else>{{ avatarLetter }}</template>
          </span>
          <Button
            v-if="isLoggedIn"
            type="button"
            size="icon-sm"
            class="absolute -bottom-0.5 -end-0.5 size-8 rounded-full border bg-background text-foreground shadow-sm hover:bg-accent"
            :disabled="isUploadingAvatar"
            data-id="user-center-change-avatar"
            :title="t('userCenter.changeAvatar', 'Change avatar')"
            @click="onPickAvatar"
          >
            <LoaderCircle
              v-if="isUploadingAvatar"
              class="size-3.5 animate-spin"
            />
            <Camera
              v-else
              class="size-3.5"
            />
          </Button>
          <input
            ref="avatarInputRef"
            type="file"
            accept="image/*"
            class="hidden"
            data-id="user-center-avatar-input"
            @change="onAvatarSelected"
          >
        </div>
        <p
          v-if="isLoggedIn"
          class="mt-3 text-sm font-medium"
          data-id="user-center-display-name"
        >
          {{ displayName }}
        </p>
        <Button
          v-if="!isLoggedIn"
          type="button"
          class="mt-4 rounded-xl"
          data-id="user-center-login"
          @click="homeShell.openLogin()"
        >
          {{ t('reader.login', 'Log in') }}
        </Button>
      </div>
      <div class="mt-6 w-full">
        <PlanStatusCard
          clickable
          @click="onOpenChild('plans')"
          @buy-tokens="onBuyTokens"
        />
      </div>
      <div :class="actionGroupClass">
        <button
          :class="rowClass"
          type="button"
          data-id="user-center-plans"
          @click="onOpenChild('plans')"
        >
          <Crown class="size-4 shrink-0 text-violet-600 dark:text-violet-400" />
          <span class="min-w-0 flex-1 truncate">{{ t('userCenter.plans', 'Plans') }}</span>
          <ChevronRight
            class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100"
          />
        </button>
      </div>
      <div :class="dividedGroupClass">
        <button
          :class="rowClass"
          type="button"
          data-id="user-center-orders"
          @click="onOpenChild('orders')"
        >
          <ShoppingBag class="size-4 shrink-0 text-muted-foreground" />
          <span class="min-w-0 flex-1 truncate">{{ t('userCenter.orders', 'Orders') }}</span>
          <ChevronRight
            class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100"
          />
        </button>
        <button
          v-if="canRestorePurchases"
          :class="rowClass"
          type="button"
          :disabled="isRestoringPurchases"
          data-id="user-center-restore-purchase"
          @click="onRestorePurchases"
        >
          <LoaderCircle
            v-if="isRestoringPurchases"
            class="size-4 shrink-0 animate-spin text-muted-foreground"
          />
          <RotateCcw
            v-else
            class="size-4 shrink-0 text-muted-foreground"
          />
          <span class="min-w-0 flex-1 truncate">{{ t('share_restore_purchases', 'Restore purchases') }}</span>
        </button>
        <button
          :class="rowClass"
          type="button"
          data-id="user-center-ai-usage"
          @click="onOpenChild('aiUsage')"
        >
          <Sparkles class="size-4 shrink-0 text-muted-foreground" :stroke-width="1.75" />
          <span class="min-w-0 flex-1 truncate">{{ t('userCenter.aiUsage', 'AI usage') }}</span>
          <span
            v-if="aiUsageRemainingLabel"
            class="max-w-[40%] shrink-0 truncate text-xs tabular-nums text-muted-foreground"
            dir="ltr"
            data-id="user-center-ai-usage-remaining"
          >{{ aiUsageRemainingLabel }}</span>
          <ChevronRight
            class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100"
          />
        </button>
      </div>
      <div :class="actionGroupClass">
        <button
          :class="rowClass"
          type="button"
          data-id="user-center-sync"
          @click="onOpenChild('syncSettings')"
        >
          <Cloud
            class="size-4 shrink-0"
            :class="iconClass"
            data-id="user-center-sync-health"
            :data-health="health"
          />
          <span class="min-w-0 flex-1 truncate">{{ t('userCenter.sync', 'Data sync') }}</span>
          <span
            v-if="syncButtonDetail"
            class="max-w-[40%] shrink-0 truncate text-xs"
            :class="isOfficialStorageFull ? 'text-destructive' : 'text-muted-foreground'"
            dir="ltr"
            data-id="user-center-sync-detail"
          >{{ syncButtonDetail }}</span>
          <ChevronRight
            class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100"
          />
        </button>
      </div>
      <div :class="dividedGroupClass">
        <button
          :class="rowClass"
          type="button"
          data-id="user-center-join-promotion"
          @click="onOpenChild('promotion')"
        >
          <Megaphone class="size-4 shrink-0 text-muted-foreground" />
          <span class="min-w-0 flex-1 truncate">{{ t('userCenter.joinPromotion', 'Referrals') }}</span>
          <ChevronRight
            class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100"
          />
        </button>
        <button
          :class="rowClass"
          type="button"
          data-id="user-center-account-settings"
          @click="onOpenChild('accountSettings')"
        >
          <UserRoundPen class="size-4 shrink-0 text-muted-foreground" />
          <span class="min-w-0 flex-1 truncate">{{ t('userCenter.accountSettings', 'Account settings') }}</span>
          <ChevronRight
            class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100"
          />
        </button>
        <Teleport :to="resolveOverlayRoot()">
          <button
            v-if="confirmLogout"
            ref="logoutMaskRef"
            type="button"
            class="fixed inset-0 z-40 cursor-default border-0 bg-transparent p-0 outline-none focus-visible:outline-none"
            data-id="user-rail-logout-mask"
            :aria-label="t('reader.close', 'Close')"
            @click.stop.prevent="closeConfirmLogout"
          />
        </Teleport>
        <PopoverRoot
          v-if="isLoggedIn"
          v-model:open="confirmLogout"
        >
          <PopoverTrigger as-child>
            <button
              :class="rowClass"
              type="button"
              data-id="user-rail-logout"
            >
              <LogOut class="size-4 shrink-0 text-muted-foreground" />
              <span class="min-w-0 flex-1 truncate">{{ t('userCenter.logout', 'Sign out') }}</span>
            </button>
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent
              side="top"
              align="end"
              :side-offset="6"
              class="z-[60] w-64 rounded-md border bg-popover p-3 text-popover-foreground shadow-md"
              data-id="user-rail-confirm"
              @pointer-down-outside="onLogoutPointerDownOutside"
              @focus-outside="onLogoutPointerDownOutside"
            >
              <p class="text-xs leading-5 text-muted-foreground">
                {{ t('userCenter.logoutConfirm', 'Sign out now?') }}
              </p>
              <div class="mt-2 flex justify-end gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  @click="confirmLogout = false"
                >
                  {{ t('bookshelf.cancel', 'Cancel') }}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  data-id="user-rail-confirm-logout"
                  @click="onLogout()"
                >
                  {{ t('userCenter.logout', 'Sign out') }}
                </Button>
              </div>
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
      </div>
      <div
        v-if="!homeShell.isWide"
        :class="actionGroupClass"
      >
        <button
          :class="rowClass"
          type="button"
          data-id="user-center-system-settings"
          @click="homeShell.openRailOverlay()"
        >
          <Settings class="size-4 shrink-0 text-muted-foreground" />
          <span class="min-w-0 flex-1">
            <span class="block truncate">{{ t('app.systemSettings', 'System settings') }}</span>
            <span class="mt-0.5 block truncate text-xs text-muted-foreground">{{ t('userCenter.systemSettingsHint', 'Theme, language, feedback, and more') }}</span>
          </span>
          <ChevronRight class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100" />
        </button>
      </div>
      </div>
    </div>

    <div
      v-if="isAccountSettings"
      :class="[leafLayerClass, THIN_SCROLLBAR_CLASS, 'overflow-y-auto px-4 py-4']"
      data-id="user-center-account-settings-page"
    >
      <div :class="contentClass">
      <button
        :class="rowClass"
        type="button"
        data-id="user-center-change-nickname"
        @click="showNicknameDialog = true"
      >
        <UserRound class="size-4 shrink-0 text-muted-foreground" />
        <span class="min-w-0 flex-1 truncate">{{ t('userCenter.nickname', 'Nickname') }}</span>
        <span class="max-w-[40%] truncate text-xs text-muted-foreground">
          {{ nicknameRowLabel }}
        </span>
        <ChevronRight
          class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100"
          data-id="user-center-nickname-arrow"
        />
      </button>
      <button
        :class="rowClass"
        type="button"
        data-id="user-center-bind-email"
        @click="showEmailDialog = true"
      >
        <Mail class="size-4 shrink-0 text-muted-foreground" />
        <span class="min-w-0 flex-1 truncate">{{ t('userCenter.email', 'Email') }}</span>
        <span class="max-w-[40%] truncate text-xs text-muted-foreground">
          {{ emailRowLabel }}
        </span>
        <ChevronRight
          class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100"
          data-id="user-center-email-arrow"
        />
      </button>
      <p
        v-if="!boundEmail"
        class="w-[80%] ps-10 text-xs leading-snug text-muted-foreground"
      >
        {{ t('userCenter.bindEmailHint', 'Sign in on any platform after binding an email.') }}
      </p>
      <button
        :class="[rowClass, 'text-destructive']"
        type="button"
        data-id="user-rail-delete"
        @click="homeShell.openDeleteAccount()"
      >
        <Trash2 class="size-4 shrink-0" />
        <span class="min-w-0 flex-1 truncate">{{ t('userCenter.deleteAccount', 'Delete account') }}</span>
      </button>
      </div>
    </div>

    <div
      v-if="isPromotionSection"
      :class="stackLayerClass"
    >
      <PromotionPage
        v-show="isPromotion"
        class="min-h-0 w-full flex-1"
      />
      <PromotionOrdersPage
        v-if="isPromotionOrders"
        class="absolute inset-0 z-10"
      />
      <PromotionRules
        v-if="isPromotionRules"
        class="absolute inset-0 z-10"
      />
      <PromotionSettlementPage
        v-if="isPromotionSettlement"
        class="absolute inset-0 z-10"
      />
    </div>
    <OrdersPage
      v-if="isOrders"
      :class="leafLayerClass"
    />
    <div
      v-if="isPlansStack"
      :class="stackLayerClass"
    >
      <PlansPage
        v-show="isPlans"
        class="min-h-0 w-full flex-1"
      />
      <CheckoutPage
        v-if="isCheckout"
        class="absolute inset-0 z-10"
      />
    </div>
    <AiUsagePage
      v-if="isAiUsage"
      :class="leafLayerClass"
    />
    <FeedbackPage
      v-if="isFeedback"
      :class="leafLayerClass"
    />
    <ChangelogPage
      v-if="isChangelog"
      :class="leafLayerClass"
    />
    <HelpSection
      v-if="isHelp"
      :class="leafLayerClass"
    />

    <div
      v-if="isLegal"
      :class="[leafLayerClass, THIN_SCROLLBAR_CLASS, 'overflow-y-auto px-4 py-4']"
      data-id="user-center-legal"
    >
      <div :class="contentClass">
      <a
        :class="rowClass"
        :href="legalHrefs.privacyPolicy"
        target="_blank"
        rel="noopener noreferrer"
        data-id="user-center-privacy-policy"
        @click.prevent="onOpenLegalDoc(legalHrefs.privacyPolicy)"
      >
        <span class="min-w-0 flex-1 truncate">{{ t('userCenter.privacyPolicy', 'Privacy policy') }}</span>
        <ExternalLink class="size-4 shrink-0 text-muted-foreground" />
      </a>
      <a
        :class="rowClass"
        :href="legalHrefs.termsOfService"
        target="_blank"
        rel="noopener noreferrer"
        data-id="user-center-terms-of-service"
        @click.prevent="onOpenLegalDoc(legalHrefs.termsOfService)"
      >
        <span class="min-w-0 flex-1 truncate">{{ t('userCenter.termsOfService', 'Terms of service') }}</span>
        <ExternalLink class="size-4 shrink-0 text-muted-foreground" />
      </a>
      <a
        :class="rowClass"
        :href="legalHrefs.membershipAgreement"
        target="_blank"
        rel="noopener noreferrer"
        data-id="user-center-membership-agreement"
        @click.prevent="onOpenLegalDoc(legalHrefs.membershipAgreement)"
      >
        <span class="min-w-0 flex-1 truncate">{{ t('userCenter.membershipAgreement', 'Membership agreement') }}</span>
        <ExternalLink class="size-4 shrink-0 text-muted-foreground" />
      </a>
      <a
        :class="rowClass"
        :href="legalHrefs.autoRenewal"
        target="_blank"
        rel="noopener noreferrer"
        data-id="user-center-auto-renewal"
        @click.prevent="onOpenLegalDoc(legalHrefs.autoRenewal)"
      >
        <span class="min-w-0 flex-1 truncate">{{ t('userCenter.autoRenewalAgreement', 'Automatic renewal agreement') }}</span>
        <ExternalLink class="size-4 shrink-0 text-muted-foreground" />
      </a>
      </div>
    </div>

    <CloudSyncSettings
      v-if="isSyncSettings"
      :class="leafLayerClass"
    />
    </div>

    <AvatarCropDialog
      :open="isAvatarCropOpen"
      :file="avatarCropFile"
      @close="avatarCropFile = null"
      @confirm="onAvatarCropped"
    />
    <ChangeNicknameDialog
      :open="showNicknameDialog"
      @close="showNicknameDialog = false"
    />
    <BindEmailDialog
      :open="showEmailDialog"
      @close="showEmailDialog = false"
    />
    <TokenPacksPurchase
      :open="isTokenPacksOpen"
      @close="isTokenPacksOpen = false"
    />
  </div>
</template>
