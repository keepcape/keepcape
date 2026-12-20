<script setup lang="ts">
import { toBookshelfPorts } from '@/bookshelf/IBookshelfPorts'
import { computed, ref, watch } from 'vue'
import { useUserRailSwipe } from '@/app-shell/useUserRailSwipe'
import { ArrowLeft, FolderInput, Link, Plus, X } from '@lucide/vue'
import { AppOverlay } from '@/components/ui/overlay'
import { Button } from '@/components/ui/button'
import { useAdaptiveChrome, useHistoryLayer } from '@/composables'
import { isExternalFileDrag } from '@/drag-opener/useFileDragOpener'
import { getHostContext, hasHostContext, joinHostAssetUrl } from '@/hostContext'
import { useLocale } from '@/i18n'
import { formatCatalogExtensions } from '@/mediaTypes/formatCatalog'
import { toErrorMessage } from '@/lib/toErrorMessage'
import { DomNotifier } from '@/notifier/DomNotifier'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { ALL_FOLDER_ID, UNCATEGORIZED_FOLDER_ID } from './types'
import { useBookshelfStore } from './useBookshelfStore'
import ImportSourceRow from './ImportSourceRow.vue'
import {
  cloudImportEntries,
  cloudImportPlatform,
  type ImportCatalogEntry,
} from './import/importCatalogs'
import { readDroppedBooks } from './import/importDrop'
import { googleDriveIconPath, googleDriveImportId } from './google-drive/catalog'
import { pickGoogleDriveIntoShelf } from './google-drive/pickGoogleDrive'
import { bookshelfImportFrom } from './IBookshelfImport'
import { dropboxIconPath, dropboxImportId } from './dropbox/catalog'
import DropboxBrowser from './dropbox/DropboxBrowser.vue'
import { oneDriveIconPath, oneDrivePersonalImportId } from './onedrive/catalog'
import OneDriveBrowser from './onedrive/OneDriveBrowser.vue'
import { baiduIconPath, baiduImportId } from './baidu/catalog'
import BaiduBrowser from './baidu/BaiduBrowser.vue'
import UrlImportForm from './import/UrlImportForm.vue'

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const shelfPorts = () => toBookshelfPorts(getHostContext())
const notifier = new DomNotifier()
const { layoutSize, width } = useAdaptiveChrome()
const isCompact = computed(() => layoutSize.value === 'compact')
const isDesktopDevice = computed(
  () => !hasHostContext() || getHostContext().device.getDeviceType() === 'desktop',
)
const isWebHost = computed(
  () => hasHostContext() && getHostContext().device.getHostType() === 'web',
)
const isHarmonyOs = computed(() => {
  if (!hasHostContext()) {
    return false
  }
  const device = getHostContext().device
  if (typeof device.getOS !== 'function') {
    return false
  }
  return device.getOS(true).replace(/\s/g, '').toLowerCase() === 'harmonyos'
})
const visibleCloudImportEntries = computed(() =>
  isHarmonyOs.value
    ? cloudImportEntries.filter((entry) => entry.id !== googleDriveImportId)
    : cloudImportEntries,
)
const showDropZone = computed(() => isDesktopDevice.value && !isCompact.value)
const isPanelOpen = computed(() => bookshelf.isImportPanelOpen)
const importSwipeWidth = computed(() => Math.max(width.value, 1))
const isImportSwipeOpen = computed(() => isCompact.value && isPanelOpen.value)
const directionRoot = ref<HTMLElement | null>(
  typeof document === 'undefined' ? null : document.documentElement,
)
const {
  isOverlayVisible: isImportSwipeVisible,
  railStyle: importSwipeStyle,
  backdropStyle: importSwipeBackdropStyle,
  onClosePointerDown: onImportSwipePointerDown,
  onRailClickCapture: onImportSwipeClickCapture,
} = useUserRailSwipe({
  shellRef: directionRoot,
  railWidth: importSwipeWidth,
  isEnabled: isCompact,
  isOpen: isImportSwipeOpen,
  onOpen: () => undefined,
  onClose: () => {
    bookshelf.closeImportPanel()
  },
})

const isImportSwipeField = (target: EventTarget | null) => {
  const el = target instanceof Element ? target : null
  return !!el?.closest('input, textarea, select')
}

const onImportPointerDown = (event: PointerEvent) => {
  if (!isCompact.value || isImportSwipeField(event.target)) {
    return
  }
  onImportSwipePointerDown(event)
}

const onImportClickCapture = (event: MouseEvent) => {
  if (!isCompact.value) {
    return
  }
  onImportSwipeClickCapture(event)
}

const cloudBrowserId = ref<string | null>(null)
const isUrlFormOpen = ref(false)
const isDropActive = ref(false)
const authorizedCloudIds = ref<string[]>([])
const revokingCloudId = ref('')

const cloudIconPaths: Record<string, string> = {
  [googleDriveImportId]: googleDriveIconPath,
  [dropboxImportId]: dropboxIconPath,
  [oneDrivePersonalImportId]: oneDriveIconPath,
  'onedrive-work': oneDriveIconPath,
  [baiduImportId]: baiduIconPath,
}

const cloudIconSrc = (id: string) => {
  const path = cloudIconPaths[id]
  return path ? joinHostAssetUrl(path) : ''
}

const entryText = (entry: ImportCatalogEntry) => ({
  title: t(entry.titleKey, entry.titleFallback),
  description: t(entry.descriptionKey, entry.descriptionFallback),
})

const baiduPlatformMessage = () =>
  t('bookshelf.importBaiduPlatforms', 'Supported on mobile and desktop only')

const isBaiduUnavailable = (id: string) => id === baiduImportId && isWebHost.value

const baiduPlatformNote = (id: string) => (isBaiduUnavailable(id) ? baiduPlatformMessage() : '')

const destinationFolderId = computed(() => {
  if (bookshelf.importPanelFolderId) {
    return bookshelf.importPanelFolderId
  }
  const current = bookshelf.resolvedFolderId
  if (current === ALL_FOLDER_ID || current === UNCATEGORIZED_FOLDER_ID) {
    return ''
  }
  return current
})

const destinationFolderName = computed(() => {
  const id = destinationFolderId.value
  if (!id) {
    return ''
  }
  return bookshelf.folders.find((folder) => folder.id === id)?.name ?? ''
})

const isCloudBrowserOpen = computed(() => cloudBrowserId.value != null)
const isRemoteBrowserOpen = computed(() => isCloudBrowserOpen.value || isUrlFormOpen.value)

const panelTitle = computed(() => {
  if (cloudBrowserId.value === dropboxImportId) {
    return t('bookshelf.importDropboxRoot', 'Dropbox')
  }
  if (cloudBrowserId.value === baiduImportId) {
    return t('bookshelf.importBaiduRoot', 'Baidu Netdisk')
  }
  if (isCloudBrowserOpen.value) {
    return t('bookshelf.importOneDriveRoot', 'OneDrive')
  }
  return t('bookshelf.import', 'Import')
})

const IMPORT_FORMAT_HINT_EXTENSIONS = ['.epub', '.pdf', '.mobi', '.azw3', '.fb2', '.txt'] as const

const importFormatHint = computed(() => {
  const available = new Set(formatCatalogExtensions())
  const formats = IMPORT_FORMAT_HINT_EXTENSIONS.filter((extension) => available.has(extension))
    .map((extension) => extension.slice(1).toUpperCase())
    .join(' · ')
  return formats
})

const canChooseDirectories = computed(() => bookshelf.canChooseDirectories(shelfPorts()))

const isCloudBrowserLayerOpen = computed(() => isPanelOpen.value && cloudBrowserId.value != null)
const isUrlFormLayerOpen = computed(() => isPanelOpen.value && isUrlFormOpen.value)

useHistoryLayer(isPanelOpen, () => {
  bookshelf.closeImportPanel()
})
useHistoryLayer(isCloudBrowserLayerOpen, () => {
  cloudBrowserId.value = null
})
useHistoryLayer(isUrlFormLayerOpen, () => {
  isUrlFormOpen.value = false
})

const isCloudAuthorized = (id: string) => authorizedCloudIds.value.includes(id)

const refreshCloudAuthorization = async () => {
  if (!hasHostContext()) {
    authorizedCloudIds.value = []
    return
  }
  const credentials = getHostContext().services.netdiskCredentials
  const ids = await Promise.all(
    cloudImportEntries.map(async (entry) => {
      const platform = cloudImportPlatform(entry.id)
      if (!platform) {
        return ''
      }
      const token = await credentials.readAccessToken(platform)
      return token ? entry.id : ''
    }),
  )
  authorizedCloudIds.value = ids.filter((id) => id !== '')
}

watch(isPanelOpen, (open) => {
  isDropActive.value = false
  if (!open) {
    cloudBrowserId.value = null
    isUrlFormOpen.value = false
    revokingCloudId.value = ''
    return
  }
  void refreshCloudAuthorization()
})

watch(cloudBrowserId, (id, previous) => {
  if (previous != null && id == null && isPanelOpen.value) {
    void refreshCloudAuthorization()
  }
})

const closePanel = () => {
  bookshelf.closeImportPanel()
}

const leaveCloudBrowser = () => {
  cloudBrowserId.value = null
}

const onBack = () => {
  if (isUrlFormOpen.value) {
    isUrlFormOpen.value = false
    return
  }
  if (cloudBrowserId.value) {
    leaveCloudBrowser()
    return
  }
  closePanel()
}

const openUrlForm = () => {
  isUrlFormOpen.value = true
}

const importFolderId = () => destinationFolderId.value || undefined

const onCloudEntry = (entry: ImportCatalogEntry) => {
  if (isBaiduUnavailable(entry.id)) {
    notifier.info(baiduPlatformMessage())
    return
  }
  if (entry.id === googleDriveImportId) {
    const host = getHostContext()
    void pickGoogleDriveIntoShelf({
      googleDrive: host.services.googleDrive,
      usesEmbeddedOauth: host.usesEmbeddedOauth,
      folderId: importFolderId(),
      translate: t,
      notifyError: (message, options) => notifier.error(message, options),
      notifyInfo: (message, options) => notifier.info(message, options),
      bookshelf: {
        ...bookshelfImportFrom(bookshelf, shelfPorts()),
        isImporting: bookshelf.isImporting,
        get errorMessage() {
          return bookshelf.errorMessage
        },
        set errorMessage(value: string) {
          bookshelf.errorMessage = value
        },
      },
    }).finally(() => {
      void refreshCloudAuthorization()
    })
    return
  }
  if (
    entry.id === dropboxImportId ||
    entry.id === oneDrivePersonalImportId ||
    entry.id === baiduImportId
  ) {
    cloudBrowserId.value = entry.id
  }
}

const onRevokeCloud = async (entry: ImportCatalogEntry) => {
  const platform = cloudImportPlatform(entry.id)
  if (!platform || !hasHostContext() || revokingCloudId.value) {
    return
  }
  revokingCloudId.value = entry.id
  try {
    const host = getHostContext()
    const removed = await host.services.netdiskCredentials.remove(platform)
    if (!removed) {
      notifier.error(
        t('bookshelf.importCloudRevokeFailed', 'Could not remove authorization. Try again.'),
      )
      return
    }
    authorizedCloudIds.value = authorizedCloudIds.value.filter((id) => id !== entry.id)
  } catch (error) {
    notifier.error(toErrorMessage(error))
  } finally {
    if (revokingCloudId.value === entry.id) {
      revokingCloudId.value = ''
    }
  }
}

const onPickFiles = () => {
  void bookshelf.importFiles(shelfPorts(), importFolderId())
}

const onPickFolder = () => {
  void bookshelf.importFolders(shelfPorts(), importFolderId())
}

const containsDropTarget = (event: DragEvent) => {
  const current = event.currentTarget
  const related = event.relatedTarget
  return current instanceof Node && related instanceof Node && current.contains(related)
}

const onDropEnter = (event: DragEvent) => {
  if (!isExternalFileDrag(event) || containsDropTarget(event)) {
    return
  }
  isDropActive.value = true
}

const onDropOver = (event: DragEvent) => {
  if (!isExternalFileDrag(event)) {
    return
  }
  event.preventDefault()
  if (event.dataTransfer) {
    event.dataTransfer.dropEffect = 'copy'
  }
}

const onDropLeave = (event: DragEvent) => {
  if (!isExternalFileDrag(event) || containsDropTarget(event)) {
    return
  }
  isDropActive.value = false
}

const onDrop = async (event: DragEvent) => {
  event.preventDefault()
  isDropActive.value = false
  if (bookshelf.isImporting) {
    return
  }
  try {
    const dropped = await readDroppedBooks(event.dataTransfer)
    if (dropped.files.length === 0 && dropped.directories.length === 0) {
      notifier.error(t('bookshelf.importDropEmpty', 'Drop a supported book file or folder'))
      return
    }
    const folderId = importFolderId()
    if (dropped.files.length > 0) {
      const result = await bookshelf.importHandles(shelfPorts(), dropped.files, folderId)
      if (result.cancelled) {
        return
      }
    }
    if (dropped.directories.length > 0) {
      await bookshelf.importDirectoryHandles(shelfPorts(), dropped.directories, folderId)
    }
  } catch (error) {
    notifier.error(toErrorMessage(error))
  }
}
</script>

<template>
  <AppOverlay
    :open="isCompact ? isImportSwipeVisible : isPanelOpen"
    overlay-id="bookshelf-import-overlay"
    :padded="!isCompact"
    :close-on-backdrop="!isCompact"
    :animated="!isCompact"
    :backdrop-style="isCompact ? importSwipeBackdropStyle : undefined"
    :backdrop-class="isCompact ? 'bg-black/40 touch-none' : 'import-overlay-backdrop bg-black/40'"
    :content-class="isCompact ? '' : 'items-center justify-center'"
    @close="closePanel"
  >
    <div
      class="flex min-h-0 flex-col overflow-hidden text-popover-foreground"
      :class="
        isCompact
          ? 'h-full w-full touch-pan-y bg-background pt-[var(--safe-t)] pr-[var(--safe-r)] pb-[var(--safe-b)] pl-[var(--safe-l)] will-change-transform'
          : 'import-panel h-[min(640px,100%)] w-[min(480px,100%)] rounded-xl border bg-popover shadow-lg'
      "
      :style="isCompact ? importSwipeStyle : undefined"
      data-id="bookshelf-import-panel"
      role="dialog"
      aria-modal="true"
      :aria-label="panelTitle"
      @pointerdown="onImportPointerDown"
      @click.capture="onImportClickCapture"
    >
      <div class="flex min-h-0 flex-1 flex-col">
        <header
          v-if="!isRemoteBrowserOpen"
          class="flex shrink-0 items-start gap-2"
          :class="isCompact ? 'px-3 py-3' : 'border-b px-4 py-3'"
        >
          <Button
            v-if="isCompact"
            type="button"
            size="icon-sm"
            variant="ghost"
            class="text-muted-foreground hover:bg-accent hover:text-foreground"
            data-id="bookshelf-import-back"
            :title="t('bookshelf.importBack', 'Back')"
            @click="onBack"
          >
            <ArrowLeft class="size-4 rtl:-scale-x-100" />
          </Button>
          <div class="min-w-0 flex-1 pt-0.5">
            <h2 class="truncate text-base font-medium" data-id="bookshelf-import-title">
              {{ panelTitle }}
            </h2>
            <p
              v-if="importFormatHint"
              class="mt-0.5 text-xs leading-relaxed text-muted-foreground"
              data-id="bookshelf-import-formats"
            >
              {{ importFormatHint }}
            </p>
            <p
              v-if="destinationFolderName"
              class="mt-0.5 truncate text-xs text-muted-foreground"
              data-id="bookshelf-import-destination"
            >
              {{
                t('bookshelf.importDestination', 'Adding to {name}', {
                  name: destinationFolderName,
                })
              }}
            </p>
          </div>
          <Button
            v-if="!isCompact"
            type="button"
            size="icon-sm"
            variant="ghost"
            class="text-muted-foreground hover:bg-accent hover:text-foreground"
            data-id="bookshelf-import-close"
            :title="t('bookshelf.importClose', 'Close')"
            @click="closePanel"
          >
            <X class="size-4" />
          </Button>
        </header>
        <div
          :class="
            isRemoteBrowserOpen
              ? 'flex min-h-0 flex-1 flex-col'
              : ['min-h-0 flex-1 overflow-y-auto overscroll-contain', THIN_SCROLLBAR_CLASS]
          "
        >
          <UrlImportForm
            v-if="isUrlFormOpen"
            :folder-id="destinationFolderId || undefined"
            :is-compact="isCompact"
            :destination-label="
              destinationFolderName
                ? t('bookshelf.importDestination', 'Adding to {name}', {
                    name: destinationFolderName,
                  })
                : ''
            "
            @back="isUrlFormOpen = false"
            @close="closePanel"
          />
          <DropboxBrowser
            v-else-if="cloudBrowserId === dropboxImportId"
            :shelf-folder-id="destinationFolderId || undefined"
            :destination-label="
              destinationFolderName
                ? t('bookshelf.importDestination', 'Adding to {name}', {
                    name: destinationFolderName,
                  })
                : ''
            "
            @close="leaveCloudBrowser"
          />
          <BaiduBrowser
            v-else-if="cloudBrowserId === baiduImportId"
            :shelf-folder-id="destinationFolderId || undefined"
            :destination-label="
              destinationFolderName
                ? t('bookshelf.importDestination', 'Adding to {name}', {
                    name: destinationFolderName,
                  })
                : ''
            "
            @close="leaveCloudBrowser"
          />
          <OneDriveBrowser
            v-else-if="cloudBrowserId === oneDrivePersonalImportId"
            :shelf-folder-id="destinationFolderId || undefined"
            :destination-label="
              destinationFolderName
                ? t('bookshelf.importDestination', 'Adding to {name}', {
                    name: destinationFolderName,
                  })
                : ''
            "
            @close="leaveCloudBrowser"
          />
          <div v-else>
            <div
              v-if="showDropZone"
              class="mx-3 mt-3 flex min-h-28 items-center justify-center rounded-xl border border-dashed px-4 py-8 text-center text-sm leading-relaxed text-muted-foreground"
              :class="isDropActive ? 'border-primary bg-accent text-foreground' : ''"
              data-id="bookshelf-import-dropzone"
              @dragenter="onDropEnter"
              @dragover="onDropOver"
              @dragleave="onDropLeave"
              @drop="onDrop"
            >
              {{
                t(
                  'bookshelf.importDropHint',
                  'Drop files or a folder here to add them to your shelf',
                )
              }}
            </div>
            <div class="flex flex-col gap-4 px-1 py-2" data-id="bookshelf-import-sources">
              <section>
                <h3 class="px-3 py-1.5 text-xs font-medium text-muted-foreground">
                  {{ t('bookshelf.importSourceLocal', 'From this device') }}
                </h3>
                <ImportSourceRow
                  data-id="bookshelf-import-files"
                  :title="t('bookshelf.importFiles', 'Import files')"
                  :description="
                    t(
                      'bookshelf.importFilesHint',
                      'Imported files stay on the shelf so you can continue anytime',
                    )
                  "
                  :show-chevron="false"
                  :disabled="bookshelf.isImporting"
                  @select="onPickFiles"
                >
                  <template #icon>
                    <Plus class="size-5" />
                  </template>
                </ImportSourceRow>
                <ImportSourceRow
                  v-if="canChooseDirectories"
                  data-id="bookshelf-import-pick-folder"
                  :title="t('bookshelf.importFolder', 'Import folder')"
                  :description="
                    t('bookshelf.importFolderHint', 'Keep folder groups and add them all at once')
                  "
                  :show-chevron="false"
                  :disabled="bookshelf.isImporting"
                  @select="onPickFolder"
                >
                  <template #icon>
                    <FolderInput class="size-5" />
                  </template>
                </ImportSourceRow>
              </section>
              <section>
                <h3 class="px-3 py-1.5 text-xs font-medium text-muted-foreground">
                  {{ t('bookshelf.importSourceCloud', 'From a cloud drive') }}
                </h3>
                <ImportSourceRow
                  v-for="entry in visibleCloudImportEntries"
                  :key="entry.id"
                  :data-id="`bookshelf-import-entry-${entry.id}`"
                  :source-id="entry.id"
                  :title="entryText(entry).title"
                  :description="entryText(entry).description"
                  :note="baiduPlatformNote(entry.id)"
                  :unavailable="isBaiduUnavailable(entry.id)"
                  :show-chevron="entry.id !== googleDriveImportId"
                  :authorized="isCloudAuthorized(entry.id)"
                  :revoking="revokingCloudId === entry.id"
                  :disabled="bookshelf.isImporting"
                  @select="onCloudEntry(entry)"
                  @revoke="onRevokeCloud(entry)"
                >
                  <template #icon>
                    <img
                      v-if="cloudIconSrc(entry.id)"
                      :src="cloudIconSrc(entry.id)"
                      alt=""
                      class="size-6 object-contain"
                    />
                  </template>
                </ImportSourceRow>
              </section>
              <section>
                <h3 class="px-3 py-1.5 text-xs font-medium text-muted-foreground">
                  {{ t('bookshelf.importSourceUrl', 'From a link') }}
                </h3>
                <ImportSourceRow
                  data-id="bookshelf-import-url"
                  :title="t('bookshelf.importFromUrl', 'Import from a link')"
                  :description="
                    t(
                      'bookshelf.importFromUrlHint',
                      'Paste links to book files and add them to your shelf',
                    )
                  "
                  :disabled="bookshelf.isImporting"
                  @select="openUrlForm"
                >
                  <template #icon>
                    <Link class="size-5" />
                  </template>
                </ImportSourceRow>
              </section>
              <!--
                OPDS catalogs are not ready to offer from the import panel yet.
              <section>
                <h3 class="px-3 py-1.5 text-xs font-medium text-muted-foreground">
                  {{ t('bookshelf.importSourceOpds', 'OPDS') }}
                </h3>
                <ImportSourceRow
                  v-for="entry in opdsImportEntries"
                  :key="entry.id"
                  :data-id="`bookshelf-import-entry-${entry.id}`"
                  :title="entryText(entry).title"
                  :description="entryText(entry).description"
                  :disabled="bookshelf.isImporting"
                  @select="onOpdsEntry(entry)"
                >
                  <template #icon>
                    <LibraryBig class="size-5" />
                  </template>
                </ImportSourceRow>
              </section>
              -->
            </div>
          </div>
        </div>
      </div>
    </div>
  </AppOverlay>
</template>

<style>
.import-overlay-backdrop {
  animation: import-backdrop-in 220ms ease both;
}

.import-panel {
  transform-origin: center;
  animation: import-panel-in 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.pop-overlay-leave-active:has(.import-panel) {
  animation-duration: 180ms;
}

.pop-overlay-leave-active .import-overlay-backdrop {
  animation: import-backdrop-out 180ms ease both;
}

.pop-overlay-leave-active .import-panel {
  animation: import-panel-out 180ms cubic-bezier(0.4, 0, 1, 1) both;
  pointer-events: none;
}

@keyframes import-backdrop-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes import-backdrop-out {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}

@keyframes import-panel-in {
  from {
    opacity: 0;
    transform: translateY(8px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes import-panel-out {
  from {
    opacity: 1;
    transform: none;
  }
  to {
    opacity: 0;
    transform: translateY(8px) scale(0.98);
  }
}

@media (prefers-reduced-motion: reduce) {
  .import-overlay-backdrop,
  .import-panel,
  .pop-overlay-leave-active:has(.import-panel),
  .pop-overlay-leave-active .import-overlay-backdrop,
  .pop-overlay-leave-active .import-panel {
    animation: none;
  }
}
</style>
