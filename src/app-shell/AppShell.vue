<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { ExternalLink, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import AiSettingsOverlay from '@/components/reader-chrome/ai/AiSettingsOverlay.vue'
import { useAdaptiveChrome } from '@/composables/useAdaptiveChrome'
import { useHistoryLayer } from '@/composables/useHistoryLayer'
import { useLocale } from '@/i18n'
import { AppConstants } from '@/AppConstants'
import BookshelfEmptyMotion from '@/bookshelf/BookshelfEmptyMotion.vue'
import BookshelfPage from '@/bookshelf/BookshelfPage.vue'
import { useBookshelfStore } from '@/bookshelf'
import { useHomeShellStore } from '@/stores/useHomeShellStore'
import AppSidebar from './AppSidebar.vue'
import AppTopBar from './AppTopBar.vue'
import UpdateReadyDialog from './UpdateReadyDialog.vue'
import { getHostContext, hasHostContext } from '@/hostContext'
import { UserEventNames } from '@/user/UserEventNames'
import { useUserRailSwipe } from './useUserRailSwipe'

const LoginPanel = defineAsyncComponent(() => import('@/user/LoginPanel.vue'))
const DeleteAccountDialog = defineAsyncComponent(
  () => import('@/user-center/DeleteAccountDialog.vue'),
)
const ChangelogDialog = defineAsyncComponent(() => import('@/user-center/ChangelogDialog.vue'))
const AppReviewDialog = defineAsyncComponent(() => import('@/app-review/AppReviewDialog.vue'))
const ClearCacheDialog = defineAsyncComponent(() => import('./ClearCacheDialog.vue'))

const OFFICIAL_SITE_URL = 'https://www.keepcape.com/'

const { t } = useLocale()
const homeShell = useHomeShellStore()
const bookshelf = useBookshelfStore()
const isShelfEmpty = computed(
  () => !bookshelf.isInitialLoading && bookshelf.resources.length === 0,
)
const shellRef = ref<HTMLElement | null>(null)
const shellWidth = ref(0)
const { isCoarsePointer } = useAdaptiveChrome(shellRef)
let shellResizeObserver: ResizeObserver | undefined

const measureShell = () => {
  const width = shellRef.value?.clientWidth ?? 0
  if (width > 0) {
    shellWidth.value = width
  }
}

const panelWidth = computed(() => Math.max(shellWidth.value, 1))

const bindShellRef = (el: unknown) => {
  shellResizeObserver?.disconnect()
  shellResizeObserver = undefined
  shellRef.value = el instanceof HTMLElement ? el : null
  measureShell()
  if (!shellRef.value || typeof ResizeObserver === 'undefined') {
    return
  }
  shellResizeObserver = new ResizeObserver(measureShell)
  shellResizeObserver.observe(shellRef.value)
}

const loginPanelRef = ref<{ tryDismiss: () => void } | null>(null)

const dismissLoginOverlay = () => {
  loginPanelRef.value?.tryDismiss()
}

const isOverlayOpen = computed(() => homeShell.isRailOverlay)
const isLoginOpen = computed(() => homeShell.isLoginOpen)
const isDeleteAccountOpen = computed(() => homeShell.isDeleteAccountOpen)
const isAboutOpen = computed(() => homeShell.moreDialog === 'about')

const onOpenWebsite = () => {
  if (!hasHostContext()) {
    window.open(OFFICIAL_SITE_URL, '_blank', 'noopener,noreferrer')
    return
  }
  void getHostContext().urlOpener.openUrl(OFFICIAL_SITE_URL)
}

const hasBlockingOverlay = computed(
  () =>
    homeShell.isLoginOpen ||
    homeShell.isDeleteAccountOpen ||
    homeShell.moreDialog !== null ||
    homeShell.isChangelogOpen,
)
const canSwipeRail = computed(
  () => !homeShell.isWide && isCoarsePointer.value && !hasBlockingOverlay.value,
)
const canOpenRail = computed(() => bookshelf.shelfFilter !== 'recent')
const {
  isOverlayVisible,
  railStyle,
  backdropStyle,
  onOpenPointerDown,
  onClosePointerDown,
  onBackdropClick,
  onRailClickCapture,
} = useUserRailSwipe({
  shellRef,
  railWidth: panelWidth,
  isEnabled: canSwipeRail,
  canOpen: canOpenRail,
  isOpen: isOverlayOpen,
  onOpen: () => homeShell.openRailOverlay(),
  onClose: () => homeShell.closeRailOverlay(),
})

useHistoryLayer(isOverlayOpen, () => {
  homeShell.closeRailOverlay()
})

useHistoryLayer(isLoginOpen, () => {
  homeShell.closeLogin()
})

useHistoryLayer(isDeleteAccountOpen, () => {
  homeShell.closeDeleteAccount()
})

useHistoryLayer(
  computed(() => homeShell.moreDialog !== null),
  () => {
    homeShell.closeMoreDialog()
  },
)

useHistoryLayer(
  computed(() => homeShell.isChangelogOpen),
  () => {
    homeShell.closeChangelog()
  },
)

const onLoginSuccessfully = () => {
  const next = homeShell.consumePendingUserSection()
  if (!next) {
    return
  }
  homeShell.closeLogin()
  homeShell.openUserSection(next)
}

onMounted(() => {
  if (!hasHostContext()) {
    return
  }
  getHostContext().events.on(UserEventNames.LoginSuccessfully, onLoginSuccessfully)
})

onBeforeUnmount(() => {
  shellResizeObserver?.disconnect()
  if (!hasHostContext()) {
    return
  }
  getHostContext().events.off(UserEventNames.LoginSuccessfully, onLoginSuccessfully)
})
</script>

<template>
  <div
    :ref="bindShellRef"
    class="relative flex h-full w-full overflow-hidden overscroll-x-none bg-background"
    data-id="app-shell"
    @click.capture="onRailClickCapture"
  >
    <BookshelfEmptyMotion v-if="isShelfEmpty" />
    <div
      class="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden pt-safe-t"
      data-id="app-main"
      @pointerdown="onOpenPointerDown"
    >
      <AppTopBar :shell-width="shellWidth" />
      <div class="relative isolate min-h-0 flex-1 ps-safe-l pe-safe-r">
        <BookshelfPage class="absolute inset-0" />
      </div>
    </div>

    <Transition name="pop-overlay">
      <div
        v-if="isOverlayVisible && homeShell.isWide"
        class="absolute inset-0 z-30"
        data-id="user-rail-overlay"
      >
        <div
          class="import-overlay-backdrop absolute inset-0 bg-black/40 touch-none"
          role="button"
          tabindex="-1"
          data-id="user-rail-backdrop"
          :aria-label="t('app.systemSettings', 'System settings')"
          @click="onBackdropClick"
          @keydown.enter.prevent="onBackdropClick"
          @keydown.space.prevent="onBackdropClick"
          @pointerdown="onClosePointerDown"
        />
        <div class="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
          <div
            class="import-panel pointer-events-auto flex h-[min(40rem,80%)] w-[min(56rem,100%)] overflow-hidden rounded-2xl border bg-background shadow-xl"
            data-id="user-rail-panel"
            @pointerdown="onClosePointerDown"
            @click.capture="onRailClickCapture"
          >
            <AppSidebar class="max-h-full min-h-0 w-full flex-auto touch-pan-y" />
          </div>
        </div>
      </div>
    </Transition>
    <template v-if="isOverlayVisible && !homeShell.isWide">
      <div
        class="absolute inset-0 z-30 bg-black/40 touch-none"
        :style="backdropStyle"
        role="button"
        tabindex="-1"
        data-id="user-rail-backdrop"
        :aria-label="t('tabs.hideSidebar', 'Hide sidebar')"
        @click="onBackdropClick"
        @keydown.enter.prevent="onBackdropClick"
        @keydown.space.prevent="onBackdropClick"
        @pointerdown="onClosePointerDown"
      />
      <div
        class="pointer-events-none absolute inset-y-0 start-0 z-40 h-full will-change-transform"
        data-id="user-rail-overlay"
        :style="railStyle"
      >
        <div
          class="pointer-events-auto flex h-full w-full flex-col overflow-hidden bg-background"
          data-id="user-rail-panel"
          @pointerdown="onClosePointerDown"
          @click.capture="onRailClickCapture"
        >
          <AppSidebar class="max-h-full min-h-0 w-full flex-auto touch-pan-y" />
        </div>
      </div>
    </template>

    <AiSettingsOverlay
      :open="homeShell.isLoginOpen"
      data-id="app-login-overlay"
      overlay-class="z-[60]"
      @close="dismissLoginOverlay"
    >
      <LoginPanel ref="loginPanelRef" @close="homeShell.closeLogin()" />
    </AiSettingsOverlay>

    <DeleteAccountDialog />
    <ClearCacheDialog />
    <ChangelogDialog />
    <AppReviewDialog />
    <UpdateReadyDialog />

    <AppModal
      :open="isAboutOpen"
      overlay-id="app-about-dialog"
      overlay-class="z-[60]"
      panel-class="w-[min(360px,100%)]"
      @close="homeShell.closeMoreDialog()"
    >
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        class="absolute end-2 top-2"
        @click="homeShell.closeMoreDialog()"
      >
        <X class="size-4" />
      </Button>
      <h2 class="mb-2 pe-8 text-sm font-medium">
        {{ t('app.about', 'About') }}
      </h2>
      <p class="text-sm font-medium">
        {{ t('app.title', 'Keepcape') }}
      </p> 
      <p class="mt-1 text-sm text-muted-foreground">
        {{ t('app.slogan', 'Make clear what you don\'t understand.') }}
      </p>
      <button
        class="group mt-2 inline-flex items-center gap-1 text-sm text-muted-foreground"
        type="button"
        data-id="app-about-website"
        @click="onOpenWebsite"
      >
        <span class="underline-offset-4 group-hover:underline">
          {{ t('bookshelf.emptyWebsite', 'See the full introduction') }}
        </span>
        <ExternalLink
          class="size-3.5 shrink-0"
          aria-hidden="true"
        />
      </button>
      <p class="mt-3 text-xs text-muted-foreground">
        {{ t('app.version', 'Version {version}', { version: AppConstants.version }) }}
      </p>
    </AppModal>
  </div>
</template>
