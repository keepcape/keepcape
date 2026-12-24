<script setup lang="ts">
import { shelfPorts } from '@/components/bookshelf/shelfPorts'
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppShell from '@/components/app-shell/AppShell.vue'
import AiSettingsOverlay from '@/components/reader-chrome/ai/AiSettingsOverlay.vue'
import { useHistoryLayer } from '@/composables/useHistoryLayer'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useHomeShellStore } from '@/stores/useHomeShellStore'
import { pageTransitionDuration } from '@/motion/pageTransition'
import { useWorkspaceStore } from '@/stores/useWorkspaceStore'
import { useLocale } from '@/i18n'
import { useFileDragOpener } from '@/components/bookshelf/useFileDragOpener'
import { DomNotifier } from '@/notifier/DomNotifier'
import {
  consumePendingAiQuotaNotice,
  consumePendingLoginRequest,
  consumePendingStorageFullNotice,
  setAccessGateOccupied,
  UserEventNames,
} from '@/user/UserEventNames'
import { canOfferShareReward } from '@/services/share/reward/shareTopup'
import { useShareReward } from '@/components/share/useShareReward'
import { useCurrentUser } from '@/components/user/useCurrentUser'
import PrivacyConsentDialog from '@/components/privacy/PrivacyConsentDialog.vue'
import AiLanguageDialog from '@/components/reader-chrome/ai/AiLanguageDialog.vue'
import AiAccessChoiceDialog from '@/components/reader-chrome/ai/AiAccessChoiceDialog.vue'
import StorageFullDialog from '@/components/user-center/plans/StorageFullDialog.vue'

const WorkspaceView = defineAsyncComponent(() => import('@/components/workspace/WorkspaceView.vue'))
const ModelSettingsDialog = defineAsyncComponent(
  () => import('@/components/reader-chrome/ai/model/ModelSettingsDialog.vue'),
)
const ShareRewardDialog = defineAsyncComponent(
  () => import('@/components/share/ShareRewardDialog.vue'),
)

const workspace = useWorkspaceStore()
const homeShell = useHomeShellStore()
const { t } = useLocale()
const { isShareRewardOpen, isShareRewardEligible, openShareReward, closeShareReward, refreshShareRewardEligibility } =
  useShareReward(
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
const notifier = new DomNotifier()
const { overlay: fileDragOverlay } = useFileDragOpener(() =>
  hasHostContext() ? shelfPorts() : undefined,
)
const isWorkspaceSessionOpen = computed(() => workspace.hasOpenedWorkspace)
const isReaderLayerMounted = computed(
  () => workspace.hasOpenedWorkspace || workspace.isExitSettling,
)
const isReaderOnscreen = ref(false)
const isReaderCovering = ref(false)
const shelfUnderReader = ref(false)
const isReaderMounted = ref(false)
const readerLayerMs = `${pageTransitionDuration()}ms`
let readerRevealAlive = true

const showShelf = computed(
  () =>
    !workspace.isColdStartPending &&
    (workspace.view === 'home' || (shelfUnderReader.value && !isReaderCovering.value)),
)

const coverShelf = () => {
  if (workspace.view !== 'workspace') {
    return
  }
  isReaderCovering.value = true
}

const slideReaderOut = () => {
  nextTick(() => {
    requestAnimationFrame(() => {
      if (!readerRevealAlive || workspace.view === 'workspace' || !isReaderLayerMounted.value) {
        return
      }
      isReaderOnscreen.value = false
    })
  })
}

const onReaderMounted = () => {
  isReaderMounted.value = true
  if (workspace.view !== 'workspace') {
    return
  }
  isReaderOnscreen.value = true
  coverShelf()
}

watch(isReaderLayerMounted, (mounted) => {
  if (!mounted) {
    isReaderMounted.value = false
  }
})

watch(
  () => workspace.view === 'workspace' && isReaderLayerMounted.value,
  (open) => {
    if (!open) {
      isReaderCovering.value = false
      shelfUnderReader.value = false
      if (pageTransitionDuration() === 0) {
        isReaderOnscreen.value = false
        return
      }
      // Show the shelf first. Sliding in that same frame is dropped, so the
      // reader stays put until the next paint and then moves off.
      isReaderOnscreen.value = true
      slideReaderOut()
      return
    }
    shelfUnderReader.value = !workspace.isColdStartPending
    isReaderOnscreen.value = true
    isReaderCovering.value = isReaderMounted.value
  },
)
const isModelSettingsOpen = computed(() => workspace.showAiModelSettings)
const isLanguageSettingsOpen = computed(() => workspace.showAiLanguageSettings)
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
    workspace.openAiAccessChoice(undefined, isLoggedIn)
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
    workspace.openAiAccessChoice({ mode: 'quota' }, isLoggedIn)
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
  readerRevealAlive = false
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
      v-show="showShelf"
    />
    <PrivacyConsentDialog v-if="privacyConsentPending" @agreed="dismissPrivacyConsent" />
    <div
      v-if="isReaderLayerMounted"
      class="reader-layer absolute inset-0"
      :class="{ 'is-offscreen': !isReaderOnscreen }"
      :style="{ '--reader-layer-ms': readerLayerMs }"
      data-id="reader-layer"
    >
      <WorkspaceView class="h-full w-full" @vue:mounted="onReaderMounted" />
    </div>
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

<style scoped>
.reader-layer {
  z-index: 40;
  transform: translate3d(0, 0, 0);
  transition: transform var(--reader-layer-ms, 350ms) linear;
}

.reader-layer.is-offscreen {
  transform: translate3d(100%, 0, 0);
  pointer-events: none;
}

[dir='rtl'] .reader-layer.is-offscreen {
  transform: translate3d(-100%, 0, 0);
}

@media (prefers-reduced-motion: reduce) {
  .reader-layer {
    transition: none;
  }
}
</style>
