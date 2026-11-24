<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { LoaderCircle, X } from '@lucide/vue'
import { AppConstants } from '@/AppConstants'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useAdaptiveChrome } from '@/composables'
import { useLocale } from '@/i18n'
import { SMALL_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useHomeShellStore, useWorkspaceStore } from '@/stores'
import ChangelogList from './ChangelogList.vue'
import ChangelogRequestFeature from './ChangelogRequestFeature.vue'
import { readOfferedUpgradeVersion, writeOfferedUpgradeVersion } from './upgradeConfirmedVersion'
import {
  canShowUpgradePopup,
  logsNewerThan,
  newestUpgradeVersion,
  toVersionNumber,
  UPGRADE_POPUP_DELAY_MS,
} from './upgradeLog'
import { useUpgradeLog } from './useUpgradeLog'

const { t } = useLocale()
const { isCoarsePointer } = useAdaptiveChrome()
const homeShell = useHomeShellStore()
const workspace = useWorkspaceStore()
const { logs, isLoading, loadLatest, loadUnread, confirmCurrentVersion, needsUnreadPopup } = useUpgradeLog()
const downloadHref = ref('')
const offeredRemoteVersion = ref('')
const visibleLogs = computed(() => {
  if (!downloadHref.value) {
    return logs.value
  }
  return logsNewerThan(logs.value, AppConstants.version)
})

const isForeignBlocked = computed(
  () => homeShell.isLoginOpen || homeShell.isDeleteAccountOpen || homeShell.moreDialog !== null,
)

let delayTimer = 0
let hasAttempted = false
let isPendingRetry = false

const popupAllowed = () =>
  canShowUpgradePopup({
    view: workspace.view,
    isBlocked: isForeignBlocked.value,
  })

const canAttempt = () => hasHostContext() && popupAllowed()

const showLinuxDownload = async () => {
  const href = await getHostContext().resolveAppPackageHref?.()
  if (!href) {
    return false
  }
  const items = await loadLatest()
  if (!popupAllowed()) {
    hasAttempted = false
    isPendingRetry = true
    return true
  }
  const newer = logsNewerThan(items, AppConstants.version)
  const newest = newestUpgradeVersion(newer)
  if (newer.length === 0 || toVersionNumber(newest) <= toVersionNumber(readOfferedUpgradeVersion())) {
    return false
  }
  downloadHref.value = href
  offeredRemoteVersion.value = newest
  homeShell.openChangelog()
  return true
}

const attemptShow = async () => {
  if (hasAttempted || homeShell.isChangelogOpen) {
    return
  }
  if (!canAttempt()) {
    isPendingRetry = true
    return
  }
  isPendingRetry = false
  hasAttempted = true
  if (await showLinuxDownload()) {
    return
  }
  if (!needsUnreadPopup()) {
    return
  }
  downloadHref.value = ''
  offeredRemoteVersion.value = ''
  const items = await loadUnread()
  if (!popupAllowed()) {
    hasAttempted = false
    isPendingRetry = true
    return
  }
  if (items.length === 0) {
    return
  }
  homeShell.openChangelog()
}

const onDownload = () => {
  if (!downloadHref.value || !hasHostContext()) {
    return
  }
  void getHostContext().urlOpener.openUrl(downloadHref.value)
}

const close = () => {
  homeShell.closeChangelog()
}

onMounted(() => {
  delayTimer = window.setTimeout(() => {
    void attemptShow()
  }, UPGRADE_POPUP_DELAY_MS)
})

onBeforeUnmount(() => {
  window.clearTimeout(delayTimer)
})

watch([() => workspace.view, isForeignBlocked], () => {
  if (isPendingRetry) {
    void attemptShow()
  }
})

watch(
  () => homeShell.userSection,
  (section) => {
    if (section && homeShell.isChangelogOpen) {
      homeShell.closeChangelog()
    }
  },
)

watch(
  () => homeShell.isChangelogOpen,
  (isOpen, wasOpen) => {
    if (wasOpen && !isOpen) {
      if (offeredRemoteVersion.value) {
        writeOfferedUpgradeVersion(offeredRemoteVersion.value)
        offeredRemoteVersion.value = ''
        downloadHref.value = ''
        return
      }
      confirmCurrentVersion()
    }
  },
)

</script>

<template>
  <AppModal
    :open="homeShell.isChangelogOpen"
    overlay-id="app-changelog-dialog"
    panel-class="flex max-h-full w-[min(560px,100%)] flex-col overflow-hidden"
    @close="close"
  >
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        class="absolute end-2 top-2"
        :title="t('reader.close', 'Close')"
        data-id="app-changelog-close"
        @click="close"
      >
        <X class="size-4" />
      </Button>
      <h2 class="mb-3 shrink-0 pe-8 text-sm font-medium">
        {{ t('userCenter.changelog', 'What’s new') }}
      </h2>
      <div
        class="min-h-0 flex-1 overflow-y-auto"
        :class="SMALL_SCROLLBAR_CLASS"
        data-id="app-changelog-body"
      >
        <div
          v-if="isLoading"
          class="flex min-h-24 items-center justify-center text-sm text-muted-foreground"
        >
          <LoaderCircle class="size-4 animate-spin" />
        </div>
        <ChangelogList
          v-else
          :logs="visibleLogs"
          :download-href="downloadHref"
        />
      </div>
      <div class="relative z-10 mt-4 flex shrink-0 flex-col gap-3">
        <Button
          v-if="downloadHref"
          type="button"
          variant="outline"
          :class="isCoarsePointer ? 'min-h-11' : ''"
          data-id="app-changelog-download"
          @click="onDownload"
        >
          {{ t('userCenter.changelogDownload', 'Download the latest version') }}
        </Button>
        <ChangelogRequestFeature />
        <div class="flex justify-end">
          <Button
            type="button"
            :class="isCoarsePointer ? 'min-h-11' : ''"
            data-id="app-changelog-got-it"
            @click="close"
          >
            {{ t('userCenter.changelogGotIt', 'Got it') }}
          </Button>
        </div>
      </div>
  </AppModal>
</template>
