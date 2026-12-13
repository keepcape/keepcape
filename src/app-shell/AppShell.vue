<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AiSettingsOverlay from '@/components/reader-chrome/ai/AiSettingsOverlay.vue'
import { useAdaptiveChrome } from '@/composables/useAdaptiveChrome'
import { useHistoryLayer } from '@/composables/useHistoryLayer'
import { useLocale } from '@/i18n'
import BookshelfEmptyBackdrop from '@/bookshelf/BookshelfEmptyBackdrop.vue'
import BookshelfPage from '@/bookshelf/BookshelfPage.vue'
import { useBookshelfStore } from '@/bookshelf'
import { useHomeShellStore } from '@/stores/useHomeShellStore'
import AppSidebar from './AppSidebar.vue'
import AppTopBar from './AppTopBar.vue'
import { useShelfHeaderChrome } from './shelfHeaderChrome'
import UpdateReadyDialog from './UpdateReadyDialog.vue'
import { getHostContext, hasHostContext } from '@/hostContext'
import { UserEventNames } from '@/user/UserEventNames'
import { useUserRailSwipe } from './useUserRailSwipe'
import DeleteAccountDialog from '@/user-center/DeleteAccountDialog.vue'
import ChangelogDialog from '@/updater/ChangelogDialog.vue'
import AppReviewDialog from '@/app-review/AppReviewDialog.vue'
import ClearCacheDialog from './ClearCacheDialog.vue'

const LoginPanel = defineAsyncComponent(() => import('@/user/LoginPanel.vue'))

const { t } = useLocale()
const homeShell = useHomeShellStore()
const bookshelf = useBookshelfStore()
const { isNarrowShelf, headerBlockHeight } = useShelfHeaderChrome()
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

const WIDE_DRAWER_MAX_REM = 48
const WIDE_DRAWER_WIDTH_RATIO = 0.9
const wideDrawerRef = ref<HTMLElement | null>(null)
const measuredDrawerWidth = ref(0)

const estimateWideDrawerWidth = () => {
  const rootPx = Number.parseFloat(shellRef.value ? getComputedStyle(shellRef.value).fontSize : '')
  const fontSize = Number.isFinite(rootPx) && rootPx > 0 ? rootPx : 16
  return Math.min(shellWidth.value * WIDE_DRAWER_WIDTH_RATIO, WIDE_DRAWER_MAX_REM * fontSize)
}

const bindWideDrawerRef = (el: unknown) => {
  const node = el instanceof HTMLElement ? el : null
  wideDrawerRef.value = node
  measuredDrawerWidth.value = node?.clientWidth ?? 0
}

const panelWidth = computed(() => {
  if (!homeShell.isWide) {
    return Math.max(shellWidth.value, 1)
  }
  if (measuredDrawerWidth.value > 0) {
    return measuredDrawerWidth.value
  }
  return Math.max(estimateWideDrawerWidth(), 1)
})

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

const hasBlockingOverlay = computed(
  () =>
    homeShell.isLoginOpen ||
    homeShell.isDeleteAccountOpen ||
    homeShell.moreDialog !== null ||
    homeShell.isChangelogOpen,
)
const canSwipeRail = computed(
  () => isCoarsePointer.value && !hasBlockingOverlay.value,
)
const canOpenRail = computed(() => !homeShell.isWide && bookshelf.shelfFilter !== 'recent')
const railEdge = computed(() => (homeShell.isWide ? 'end' : 'start') as const)
const isWideGesture = computed(() => homeShell.isWide && isCoarsePointer.value)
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
  edge: railEdge,
  isOpen: isOverlayOpen,
  onOpen: () => homeShell.openRailOverlay(),
  onClose: () => homeShell.closeRailOverlay(),
})
const wideDrawerMotionStyle = computed(() => ({
  transform: railStyle.value.transform,
  transition: railStyle.value.transition,
}))

watch(shellWidth, () => {
  const width = wideDrawerRef.value?.clientWidth ?? 0
  if (width > 0) {
    measuredDrawerWidth.value = width
  }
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
    <BookshelfEmptyBackdrop v-if="isShelfEmpty" />
    <div
      class="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden"
      :class="isNarrowShelf ? '' : 'pt-safe-t'"
      :style="isNarrowShelf ? { '--shelf-header-h': headerBlockHeight } : undefined"
      data-id="app-main"
      @pointerdown="onOpenPointerDown"
    >
      <AppTopBar :shell-width="shellWidth" />
      <div
        class="relative isolate min-h-0 flex-1 ps-safe-l pe-safe-r"
        :class="isNarrowShelf ? '-mt-[var(--shelf-header-h)]' : ''"
      >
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
          class="user-rail-backdrop absolute inset-0 bg-black/40 touch-none"
          :class="{ 'user-rail-motion': isWideGesture }"
          role="button"
          tabindex="-1"
          data-id="user-rail-backdrop"
          :aria-label="t('app.systemSettings', 'System settings')"
          :style="isWideGesture ? backdropStyle : undefined"
          @click="onBackdropClick"
          @keydown.enter.prevent="onBackdropClick"
          @keydown.space.prevent="onBackdropClick"
          @pointerdown="onClosePointerDown"
        />
        <div
          :ref="bindWideDrawerRef"
          class="user-rail-drawer pointer-events-auto absolute inset-y-0 end-0 z-10 flex h-full w-[min(48rem,90%)] min-h-0 flex-col overflow-hidden border-s bg-background pt-safe-t pb-safe-b pe-safe-r shadow-xl rtl:pe-safe-l"
          :class="{ 'user-rail-motion': isWideGesture }"
          data-id="user-rail-panel"
          :style="isWideGesture ? wideDrawerMotionStyle : undefined"
          @pointerdown="onClosePointerDown"
          @click.capture="onRailClickCapture"
        >
          <AppSidebar class="max-h-full min-h-0 w-full flex-auto touch-pan-y" />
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
  </div>
</template>

<style>
.user-rail-backdrop {
  animation: user-rail-backdrop-in 280ms ease-out both;
}

.user-rail-drawer {
  animation: user-rail-drawer-in 280ms ease-out both;
}

[dir='rtl'] .user-rail-drawer {
  animation-name: user-rail-drawer-in-rtl;
}

.pop-overlay-leave-active:has(.user-rail-drawer) {
  animation-duration: 280ms;
}

.pop-overlay-leave-active .user-rail-backdrop {
  animation: user-rail-backdrop-out 280ms ease-out both;
}

.pop-overlay-leave-active .user-rail-drawer {
  animation: user-rail-drawer-out 280ms ease-out both;
  pointer-events: none;
}

[dir='rtl'] .pop-overlay-leave-active .user-rail-drawer {
  animation-name: user-rail-drawer-out-rtl;
}

.user-rail-motion.user-rail-backdrop,
.user-rail-motion.user-rail-drawer,
[dir='rtl'] .user-rail-motion.user-rail-drawer,
.pop-overlay-leave-active .user-rail-motion.user-rail-backdrop,
.pop-overlay-leave-active .user-rail-motion.user-rail-drawer,
[dir='rtl'] .pop-overlay-leave-active .user-rail-motion.user-rail-drawer {
  animation: none;
}

@keyframes user-rail-backdrop-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes user-rail-backdrop-out {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}

@keyframes user-rail-drawer-in {
  from {
    transform: translateX(100%);
  }
  to {
    transform: translateX(0);
  }
}

@keyframes user-rail-drawer-in-rtl {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(0);
  }
}

@keyframes user-rail-drawer-out {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(100%);
  }
}

@keyframes user-rail-drawer-out-rtl {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(-100%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .user-rail-backdrop,
  .user-rail-drawer,
  [dir='rtl'] .user-rail-drawer,
  .pop-overlay-leave-active:has(.user-rail-drawer),
  .pop-overlay-leave-active .user-rail-backdrop,
  .pop-overlay-leave-active .user-rail-drawer,
  [dir='rtl'] .pop-overlay-leave-active .user-rail-drawer {
    animation: none;
  }
}
</style>
