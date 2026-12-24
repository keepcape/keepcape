<script setup lang="ts">
import { shelfPorts } from '@/components/bookshelf/shelfPorts'
import { computed, onMounted, ref, watch } from 'vue'
import { Cloud } from '@lucide/vue'
import { formatFileSize } from '@foxycape/core/kernal/common/data'
import { SettingSelect } from '@/components/ui/setting-select'
import SettingSwitch from '@/components/reader-settings/SettingSwitch.vue'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { asStorageBackendId, type StorageBackendId } from '@/object-store'
import { useHomeShellStore } from '@/stores/useHomeShellStore'
import { requestStorageFullNotice } from '@/user/UserEventNames'
import {
  isOfficialStorageFull,
  resolveStorageFullAction,
  resolveUserPlanTier,
} from '@/user-center/plans/planTypes'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { CloudSyncEvents } from '@/cloud/CloudSyncEvents'
import { asBookSyncScope, type BookSyncScope } from '@/cloud/bookSyncScope'
import { useCloudSyncHealth } from '@/components/cloud/useCloudSyncHealth'
import { useCurrentUser } from '@/components/user/useCurrentUser'

const { t, language } = useLocale()
const currentUser = useCurrentUser(() =>
  hasHostContext() ? getHostContext().services.userSession : undefined,
)
const isLoggedIn = () => {
  currentUser.value
  return hasHostContext() && getHostContext().services.userSession.isLoggedIn()
}
const setCurrentUser = (user: typeof currentUser.value) => {
  if (hasHostContext()) {
    getHostContext().services.userSession.setCurrentUser(user)
  }
}
const homeShell = useHomeShellStore()
const bookshelf = useBookshelfStore()

const enabled = ref(false)
const scope = ref<BookSyncScope>('all')
const storageBackend = ref<StorageBackendId>('official')
const isUpdating = ref(false)
const { lastSyncAt, health, iconClass, surfaceClass, refresh } = useCloudSyncHealth(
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

const usedBytes = computed(() => currentUser.value?.currentFileLength ?? 0)
const maxBytes = computed(() => currentUser.value?.maxFileLength ?? 0)
const usageLabel = computed(() => {
  if (!Number.isFinite(usedBytes.value) || !Number.isFinite(maxBytes.value) || maxBytes.value <= 0) {
    return ''
  }
  return `${formatFileSize(usedBytes.value)} / ${formatFileSize(maxBytes.value)}`
})
const usagePercent = computed(() => {
  if (maxBytes.value <= 0) {
    return 0
  }
  return Math.min(100, Math.max(0, (usedBytes.value / maxBytes.value) * 100))
})

const isStorageFull = computed(() => isOfficialStorageFull(currentUser.value))
const planTier = computed(() => resolveUserPlanTier(currentUser.value))
const storageFullAction = computed(() => resolveStorageFullAction(planTier.value))
const storagePlansLabel = computed(() => {
  if (storageFullAction.value === 'upgrade') {
    return t('userCenter.storageFullUpgradePro', 'Get Pro')
  }
  if (storageFullAction.value === 'join') {
    return t('userCenter.storageFullJoinBasic', 'Get Basic')
  }
  return t('userCenter.plansOpen', 'View plans')
})

const openStoragePlans = () => {
  homeShell.openPlans()
}

const canEnableSync = computed(
  () => hasHostContext() && getHostContext().cloudSynchronizer.allowsSyncPlan(currentUser.value),
)

const lastSyncLabel = computed(() => {
  if (!lastSyncAt.value) {
    return ''
  }
  const date = lastSyncAt.value instanceof Date ? lastSyncAt.value : new Date(lastSyncAt.value)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  return date.toLocaleString(language.value)
})

const statusText = computed(() => {
  if (!enabled.value) {
    return t('userCenter.syncDisabled', 'Cloud sync is off.')
  }
  if (health.value === 'error') {
    return t('userCenter.syncFailed', 'Last sync failed. Will retry automatically.')
  }
  if (health.value === 'stale') {
    return lastSyncLabel.value
      ? t('userCenter.syncStale', 'No successful sync for over 10 minutes. Last synced: {date}', {
          date: lastSyncLabel.value,
        })
      : t('userCenter.syncNotStarted', 'No sync has run yet.')
  }
  if (lastSyncLabel.value) {
    return t('userCenter.lastSyncTime', 'Last synced: {date}', { date: lastSyncLabel.value })
  }
  return t('userCenter.syncNotStarted', 'No sync has run yet.')
})

const scopeOptions = computed(() => [
  {
    value: 'all',
    label: t('userCenter.syncScopeAll', 'All books'),
  },
  {
    value: 'selected',
    label: t('userCenter.syncScopeSelected', 'Selected books'),
  },
])

const readSettings = () => {
  if (!hasHostContext()) {
    return
  }
  const { cloudSyncSettings } = getHostContext()
  const user = currentUser.value
  scope.value = asBookSyncScope(user?.bookSyncScope ?? cloudSyncSettings.bookSyncScope)
  storageBackend.value = asStorageBackendId(user?.storageBackend ?? cloudSyncSettings.storageBackend)
  enabled.value = canEnableSync.value && (user?.enableCloudDataSync ?? false)
  refresh()
}

const promptLoginIfNeeded = () => {
  if (isLoggedIn()) {
    return false
  }
  homeShell.openLogin()
  return true
}

const onEnableChange = async (value: boolean) => {
  if (promptLoginIfNeeded()) {
    enabled.value = currentUser.value?.enableCloudDataSync ?? false
    return
  }
  if (value && !canEnableSync.value) {
    enabled.value = false
    homeShell.openPlans()
    return
  }
  if (isUpdating.value || !hasHostContext()) {
    enabled.value = currentUser.value?.enableCloudDataSync ?? false
    return
  }
  const previous = currentUser.value?.enableCloudDataSync ?? false
  isUpdating.value = true
  enabled.value = value
  try {
    const { cloudAccountPrefs, events } = getHostContext()
    const success = await cloudAccountPrefs.update({
      enableCloudDataSync: value,
      enableResourceFileSync: value,
    })
    if (!success) {
      enabled.value = previous
      return
    }
    const user = currentUser.value
    if (user) {
      setCurrentUser({
        ...user,
        enableCloudDataSync: value,
        enableResourceFileSync: value,
      })
    }
    events.emit(CloudSyncEvents.EnableCloudDataSyncChange, value)
    if (value && isOfficialStorageFull(currentUser.value)) {
      requestStorageFullNotice(events)
    }
  } finally {
    isUpdating.value = false
  }
}

const onScopeChange = async (value: string) => {
  const next = asBookSyncScope(value)
  const previous = scope.value
  scope.value = next
  if (promptLoginIfNeeded() || isUpdating.value || !hasHostContext()) {
    scope.value = previous
    return
  }
  isUpdating.value = true
  try {
    const { cloudAccountPrefs, cloudSyncSettings } = getHostContext()
    const success = await cloudAccountPrefs.update({ bookSyncScope: next })
    if (!success) {
      scope.value = previous
      return
    }
    const user = currentUser.value
    if (user) {
      setCurrentUser({
        ...user,
        bookSyncScope: next,
      })
    }
    await cloudSyncSettings.setBookSyncScope(next)
    if (next === 'selected') {
      await bookshelf.revokeBooksOutsideSelectedScope(shelfPorts())
    }
  } finally {
    isUpdating.value = false
  }
}

onMounted(() => {
  readSettings()
})

watch(
  () => [
    currentUser.value?.bookSyncScope,
    currentUser.value?.storageBackend,
    currentUser.value?.enableCloudDataSync,
  ],
  () => {
    if (!isUpdating.value) {
      readSettings()
    }
  },
)
</script>

<template>
  <div
    class="min-h-0 flex-1 overflow-y-auto px-4 pt-6 pb-6"
    :class="THIN_SCROLLBAR_CLASS"
    data-id="user-center-sync-settings"
  >
    <div class="mx-auto flex w-full max-w-xl flex-col gap-3">
      <div class="flex items-center gap-2 px-1">
        <span
          class="flex size-8 items-center justify-center rounded-full"
          :class="surfaceClass"
          data-id="cloud-sync-health"
          :data-health="health"
        >
          <Cloud class="size-4" :class="iconClass" />
        </span>
        <div class="min-w-0">
          <p class="text-sm font-medium">
            {{ t('userCenter.syncSettings', 'Sync settings') }}
          </p>
          <p
            class="text-xs text-muted-foreground"
            data-id="cloud-sync-status"
          >
            {{ statusText }}
          </p>
          <p
            v-if="!enabled"
            class="pt-0.5 text-xs"
            :class="health === 'localRisk' ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'"
            data-id="cloud-sync-local-risk"
          >
            {{ t('userCenter.syncLocalOnlyRisk', 'Data stays on this device and may be lost if it is damaged or the app is uninstalled.') }}
          </p>
        </div>
      </div>
      <section
        class="rounded-xl border p-3"
        data-id="cloud-sync-enable"
      >
        <SettingSwitch
          v-model="enabled"
          class="bg-transparent px-1 py-0"
          :label="t('userCenter.enableCloudSync', 'Enable cloud sync')"
          :description="t('userCenter.enableCloudSyncHint', 'Books in the sync set stay consistent across your devices, including notes, translations, and covers. A book’s own sync mark overrides the scope.')"
          @update:model-value="onEnableChange"
        />
        <p
          v-if="!isLoggedIn()"
          class="px-1 pt-2 text-sm text-brand-primary"
          data-id="cloud-sync-trial-hint"
        >
          {{ t('userCenter.newUserCloudSyncTrial', 'New users can try it free for 7 days') }}
        </p>
      </section>

      <template v-if="enabled"> 
        
        <section class="rounded-xl border p-3">
          <SettingSelect
            dense
            :model-value="scope"
            class="px-1"
            :label="t('userCenter.syncScope', 'Sync scope')"
            :options="scopeOptions"
            @update:model-value="onScopeChange"
          />
          <p class="mt-2 px-1 text-xs leading-5 text-muted-foreground">
            {{
              scope === 'selected'
                ? t('userCenter.syncScopeSelectedHint', 'Only books marked “Sync this document” on the shelf are synced.')
                : t('userCenter.syncScopeAllHint', 'Every book is synced by default, except those marked “Don’t sync this document”.')
            }}
            {{ t('userCenter.syncScopeShelfHint', 'Use the more menu of each book on the shelf to mark “Sync this document” or “Don’t sync this document”.') }}
          </p>
        </section>
        <section class="rounded-xl border p-3">
          <p class="px-1 text-xs font-medium text-muted-foreground">
            {{ t('userCenter.storageLocation', 'Storage location') }}
          </p>
          <p class="px-1 pt-1 text-sm font-medium">
            {{
              storageBackend === 'official'
                ? t('userCenter.officialStorage', 'Official storage')
                : storageBackend
            }}
          </p>
          <div
            v-if="usageLabel"
            class="mt-3 px-1"
            data-id="cloud-sync-usage"
          >
            <div class="mb-1.5 flex items-center justify-between gap-2 text-xs">
              <span class="text-muted-foreground">{{ t('userCenter.cloudStorage', 'Cloud storage') }}</span>
              <span
                class="font-medium tabular-nums"
                :class="isStorageFull ? 'text-destructive' : ''"
                dir="ltr"
              >{{ usageLabel }}</span>
            </div>
            <div class="h-2 overflow-hidden rounded-full bg-muted">
              <div
                class="h-full rounded-full"
                :class="isStorageFull ? 'bg-destructive' : 'bg-primary'"
                :style="{ width: `${usagePercent}%` }"
              />
            </div>
          </div>
          <p
            class="mt-2 px-1 text-xs leading-5 text-muted-foreground"
            data-id="cloud-sync-free-hint"
          >
            {{ t('userCenter.syncStorageFreeHint', 'To free space, mark a book as “Don’t sync this document” on the shelf. The cloud file is removed; the local file, notes, and highlights stay.') }}
          </p>
          <p
            v-if="isStorageFull"
            class="mt-2 px-1 text-xs text-destructive"
            data-id="cloud-sync-storage-full"
          >
            {{ t('userCenter.syncStorageFull', 'Cloud storage is full. New covers and book files will not upload. Mark books as “Don’t sync this document” on the shelf to free space.') }}
          </p>
          <button
            v-if="isStorageFull"
            type="button"
            class="mt-2 px-1 text-xs font-medium text-primary"
            data-id="cloud-sync-open-plans"
            @click="openStoragePlans"
          >
            {{ storagePlansLabel }}
          </button>
        </section>

       
      </template>
    </div>
  </div>
</template>
