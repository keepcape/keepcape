<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppShell from '@/app-shell/AppShell.vue'
import AiSettingsOverlay from '@/components/reader-chrome/ai/AiSettingsOverlay.vue'
import { useHistoryLayer } from '@/composables/useHistoryLayer'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useHomeShellStore } from '@/stores/useHomeShellStore'
import { useWorkspaceStore } from '@/stores/useWorkspaceStore'
import { useLocale } from '@/i18n'
import { useFileDragOpener } from '@/drag-opener/useFileDragOpener'
import { DomNotifier } from '@/notifier/DomNotifier'
import {
  consumePendingAiQuotaNotice,
  consumePendingLoginRequest,
  consumePendingStorageFullNotice,
  setAccessGateOccupied,
  UserEventNames,
} from '@/user/UserEventNames'
import { isLoggedIn } from '@/user'
import { canOfferShareReward } from '@/services/share/reward/shareTopup'
import { useShareReward } from '@/services/share/reward/useShareReward'
import PrivacyConsentDialog from '@/privacy/PrivacyConsentDialog.vue'
import AiLanguageDialog from '@/components/reader-chrome/ai/AiLanguageDialog.vue'
import AiAccessChoiceDialog from '@/components/reader-chrome/ai/AiAccessChoiceDialog.vue'
import StorageFullDialog from '@/user-center/plans/StorageFullDialog.vue'

const WorkspaceView = defineAsyncComponent(() => import('@/components/workspace/WorkspaceView.vue'))
const ModelSettingsDialog = defineAsyncComponent(
  () => import('@/components/reader-chrome/ai/model/ModelSettingsDialog.vue'),
)
const ShareRewardDialog = defineAsyncComponent(
  () => import('@/services/share/reward/ShareRewardDialog.vue'),
)

const workspace = useWorkspaceStore()
const homeShell = useHomeShellStore()
const { t } = useLocale()
const { isShareRewardOpen, isShareRewardEligible, openShareReward, closeShareReward, refreshShareRewardEligibility } =
  useShareReward()
const notifier = new DomNotifier()
const { overlay: fileDragOverlay } = useFileDragOpener()
const isWorkspaceSessionOpen = computed(() => workspace.hasOpenedWorkspace)
const isModelSettingsOpen = computed(() => workspace.showAiModelSettings)
const isLanguageSettingsOpen = computed(() => workspace.showAiLanguageSettings)
const modelSettingsDeps = computed(() => {
  const { account, storage, locale, events } = getHostContext()
  return {
    modelDeps: { kv: storage.kv, account, locale },
    events,
  }
})
const replyLanguageDeps = computed(() => {
  const { httpClient, storage, locale } = getHostContext()
  return { httpClient, storage, locale }
})
const isAiAccessChoiceOpen = computed(() => workspace.showAiAccessChoice)
const isStorageFullOpen = ref(false)
const privacyConsentPending = ref(hasHostContext() && getHostContext().privacyConsent != null)

const dismissPrivacyConsent = () => {
  privacyConsentPending.value = false
}

const sessionLayer = useHistoryLayer(isWorkspaceSessionOpen, () => {
  if (workspace.isShelfFromWorkspace) {
    workspace.showWorkspace()
    sessionLayer.reopen()
    return
  }
  workspace.exitWorkspace()
})

useHistoryLayer(isModelSettingsOpen, () => {
  workspace.closeAiModelSettings()
})

useHistoryLayer(isLanguageSettingsOpen, () => {
  workspace.closeAiLanguageSettings()
})

useHistoryLayer(isAiAccessChoiceOpen, () => {
  workspace.closeAiAccessChoice()
})

useHistoryLayer(isStorageFullOpen, () => {
  isStorageFullOpen.value = false
})

useHistoryLayer(isShareRewardOpen, () => {
  closeShareReward()
})

const showShareReward = computed(() =>
  canOfferShareReward(
    isLoggedIn(),
    workspace.aiAccessChoiceMode === 'quota',
    isShareRewardEligible.value,
  ),
)

watch(
  () => isAiAccessChoiceOpen.value && workspace.aiAccessChoiceMode === 'quota' && isLoggedIn(),
  (shouldCheck) => {
    if (!shouldCheck) {
      return
    }
    void refreshShareRewardEligibility()
  },
)

const openLoginForCurrentView = () => {
  if (workspace.view === 'workspace') {
    workspace.openLogin()
    return
  }
  homeShell.openLogin()
}

const applyNeedLogin = () => {
  const pending = consumePendingLoginRequest()
  if (!pending) {
    return
  }
  if (pending.reason === 'officialAi') {
    workspace.openAiAccessChoice()
    return
  }
  openLoginForCurrentView()
}

const applyAiQuotaNotice = () => {
  const pending = consumePendingAiQuotaNotice()
  if (!pending) {
    return
  }
  if (pending.intensity === 'dialog') {
    workspace.openAiAccessChoice({ mode: 'quota' })
    return
  }
  notifier.info(t('share_insufficient_ai_tokens', 'Official quota is used up'), {
    duration: 6000,
    action: {
      label: t('userCenter.plansBuyTokens', 'Buy a token pack'),
      onClick: () => {
        workspace.showHome()
        homeShell.openPlans('tokens')
      },
    },
  })
}

const isAnyAccessGateOpen = computed(
  () =>
    workspace.showLogin ||
    workspace.showAiAccessChoice ||
    workspace.showAiModelSettings ||
    workspace.showAiLanguageSettings ||
    homeShell.isLoginOpen ||
    isStorageFullOpen.value,
)

watch(isAnyAccessGateOpen, (occupied) => {
  setAccessGateOccupied(occupied)
}, { immediate: true })

watch(
  () =>
    workspace.showLogin ||
    workspace.showAiAccessChoice ||
    workspace.showAiModelSettings ||
    workspace.showAiLanguageSettings,
  (open) => {
    if (!open) {
      return
    }
    if (homeShell.isLoginOpen) {
      homeShell.closeLogin()
    }
    if (isStorageFullOpen.value) {
      isStorageFullOpen.value = false
    }
  },
)

watch(
  () => homeShell.isLoginOpen,
  (open) => {
    if (!open) {
      return
    }
    workspace.dismissAccessOverlays()
    if (isStorageFullOpen.value) {
      isStorageFullOpen.value = false
    }
  },
)

const openStorageFull = () => {
  workspace.dismissAccessOverlays()
  if (homeShell.isLoginOpen) {
    homeShell.closeLogin()
  }
  setAccessGateOccupied(true)
  isStorageFullOpen.value = true
}

const applyStorageFullNotice = () => {
  if (!consumePendingStorageFullNotice()) {
    return
  }
  openStorageFull()
}

const onConfigureKey = () => {
  workspace.closeAiAccessChoice()
  workspace.openAiModelSettings()
}

const onLoginOfficial = () => {
  workspace.closeAiAccessChoice()
  openLoginForCurrentView()
}

const onBuyTokens = () => {
  workspace.closeAiAccessChoice()
  workspace.showHome()
  homeShell.openPlans('tokens')
}

const onShareReward = () => {
  openShareReward()
}

const onJoinPlans = () => {
  workspace.closeAiAccessChoice()
  isStorageFullOpen.value = false
  workspace.showHome()
  homeShell.openPlans()
}

onMounted(() => {
  if (hasHostContext()) {
    getHostContext().events.on(UserEventNames.NeedLogin, applyNeedLogin)
    getHostContext().events.on(UserEventNames.AiQuotaExhausted, applyAiQuotaNotice)
    getHostContext().events.on(UserEventNames.StorageFull, applyStorageFullNotice)
  }
  applyNeedLogin()
  applyAiQuotaNotice()
  applyStorageFullNotice()
})

onBeforeUnmount(() => {
  if (hasHostContext()) {
    getHostContext().events.off(UserEventNames.NeedLogin, applyNeedLogin)
    getHostContext().events.off(UserEventNames.AiQuotaExhausted, applyAiQuotaNotice)
    getHostContext().events.off(UserEventNames.StorageFull, applyStorageFullNotice)
  }
})
</script>

<template>
  <main class="relative h-full w-full overflow-hidden bg-background">
    <AppShell
      v-if="!privacyConsentPending"
      class="absolute inset-0"
      v-show="workspace.view === 'home' && !workspace.isColdStartPending"
    />
    <PrivacyConsentDialog v-if="privacyConsentPending" @agreed="dismissPrivacyConsent" />
    <WorkspaceView
      v-if="workspace.hasOpenedWorkspace"
      class="absolute inset-0"
      v-show="workspace.view === 'workspace'"
    />
    <div
      v-if="fileDragOverlay"
      class="pointer-events-none fixed z-[80] bg-black/10"
      data-id="file-drag-overlay"
      :style="{
        top: `${fileDragOverlay.top}px`,
        left: `${fileDragOverlay.left}px`,
        width: `${fileDragOverlay.width}px`,
        height: `${fileDragOverlay.height}px`,
      }"
    />
    <AiSettingsOverlay
      :open="isModelSettingsOpen"
      data-id="app-ai-model-settings"
      @close="workspace.closeAiModelSettings()"
    >
      <ModelSettingsDialog
        v-if="isModelSettingsOpen"
        :model-deps="modelSettingsDeps.modelDeps"
        :events="modelSettingsDeps.events"
        @close="workspace.closeAiModelSettings()"
      />
    </AiSettingsOverlay>
    <AiSettingsOverlay
      :open="isLanguageSettingsOpen"
      data-id="app-ai-language-settings"
      @close="workspace.closeAiLanguageSettings()"
    >
      <AiLanguageDialog
        v-if="isLanguageSettingsOpen"
        :reply-language-deps="replyLanguageDeps"
        @close="workspace.closeAiLanguageSettings()"
      />
    </AiSettingsOverlay>
    <AiSettingsOverlay
      :open="isAiAccessChoiceOpen"
      data-id="app-ai-access-choice"
      @close="workspace.closeAiAccessChoice()"
    >
      <AiAccessChoiceDialog
        v-if="isAiAccessChoiceOpen"
        :mode="workspace.aiAccessChoiceMode"
        :show-share-reward="showShareReward"
        @close="workspace.closeAiAccessChoice()"
        @configure-key="onConfigureKey"
        @login="onLoginOfficial"
        @join-basic="onJoinPlans"
        @upgrade-pro="onJoinPlans"
        @buy-tokens="onBuyTokens"
        @share-reward="onShareReward"
      />
    </AiSettingsOverlay>
    <AiSettingsOverlay
      :open="isStorageFullOpen"
      data-id="app-storage-full"
      @close="isStorageFullOpen = false"
    >
      <StorageFullDialog
        v-if="isStorageFullOpen"
        @close="isStorageFullOpen = false"
        @join="onJoinPlans"
        @upgrade="onJoinPlans"
      />
    </AiSettingsOverlay>
    <ShareRewardDialog />
  </main>
</template>
