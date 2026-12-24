<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { formatFileSize } from '@foxycape/core/kernal/common/data'
import { ArrowLeft, Check, FileText, Folder, LoaderCircle, Plus, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useMobileHistoryStack, type HistoryTarget } from '@/composables/useMobileHistoryStack'
import { getHostContext, hasHostContext, joinHostAssetUrl } from '@/hostContext'
import { useLocale } from '@/i18n'
import { formatLocaleDate } from '@/lib/formatDisplayDate'
import { toErrorMessage } from '@/lib/toErrorMessage'
import { beginNetdiskOauth, releaseUnusedOauthPopup } from '@/netdisk/oauthPopup'
import { DomNotifier } from '@/notifier/DomNotifier'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { cloudSearchCanRequest, ONEDRIVE_SEARCH_MAX_PAGES } from '@/bookshelf/import/cloudSearchLimit'
import { formatFileIconPath } from '@/mediaTypes/formatCatalog'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import CloudFileSearch from '../import/CloudFileSearch.vue'
import type { OneDrivePickedFile } from '@/bookshelf/onedrive/oneDrive'
import { OneDriveAuthError } from '@/bookshelf/onedrive/oneDriveAuth'
import type { NetdiskPage } from '@/netdisk/INetdisk'
import { importOneDriveFiles } from '@/bookshelf/onedrive/importOneDriveFiles'
import { bookshelfImportFrom } from '@/bookshelf/IBookshelfImport'
import { shelfPorts } from '@/components/bookshelf/shelfPorts'
import {
  collapseOneDriveCrumbs,
  oneDriveCachedEntries,
  oneDriveHasMore,
  oneDriveNextPageUrl,
  storeOneDriveFolderPage,
  type OneDriveCrumb,
  type OneDriveDirectoryEntry,
  type OneDriveFolderCache,
} from '@/bookshelf/onedrive/oneDriveBrowse'

type OneDrivePathCrumb = OneDriveCrumb & {
  history?: HistoryTarget
}

const props = defineProps<{
  shelfFolderId?: string
  destinationLabel?: string
}>()

const emit = defineEmits<{
  close: []
}>()

const { t, language } = useLocale()
const { pushHistoryState, historyBack } = useMobileHistoryStack()
const bookshelf = useBookshelfStore()
const notifier = new DomNotifier()

const oneDrivePageFromNetdisk = (page: NetdiskPage) => ({
  entries: page.entries.map((entry) => ({
    id: entry.id,
    name: entry.name,
    isFolder: entry.isFolder,
    size: entry.size,
    modifiedAt: entry.modifiedAt,
    location: entry.location,
  })),
  nextLink: page.nextCursor,
})

const path = ref<OneDrivePathCrumb[]>([
  { id: '', name: t('bookshelf.importOneDriveRoot', 'OneDrive') },
])
const folderCache = new Map<string, OneDriveFolderCache>()
const entries = ref<OneDriveDirectoryEntry[]>([])
const selectedIds = ref<string[]>([])
const isSelecting = ref(false)
const phase = ref<'authorize' | 'loading' | 'ready' | 'error'>('loading')
const errorMessage = ref('')
const isConnecting = ref(false)
const isLoadingMore = ref(false)
const ellipsisOpen = ref(false)
const PRELOAD_DISTANCE = 200
const SEARCH_DELAY = 300
const query = ref('')
const searchPhase = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
const searchStopped = ref(false)
const searchError = ref('')
const searchEntries = ref<OneDriveDirectoryEntry[]>([])
const searchCache = ref<OneDriveFolderCache | undefined>(undefined)
let searchTimer: ReturnType<typeof setTimeout> | undefined
let searchSerial = 0
let searchRequest: AbortController | undefined
let searchLoading = false

const listScroller = ref<HTMLElement | null>(null)
let request: AbortController | undefined
let showSerial = 0
/** Folder whose page request is in flight. Null means idle. Root folder id is ''. */
let loadingFolderId: string | null = null
let disposed = false

const distanceToBottom = (element: HTMLElement) =>
  element.scrollHeight - element.scrollTop - element.clientHeight

const nearListBottom = (element: HTMLElement) => distanceToBottom(element) <= PRELOAD_DISTANCE

const currentFolderId = computed(() => path.value[path.value.length - 1]?.id ?? '')
const crumbViews = computed(() => collapseOneDriveCrumbs(path.value))
const hiddenCrumbs = computed(() => {
  const ellipsis = crumbViews.value.find((item) => item.kind === 'ellipsis')
  if (!ellipsis || ellipsis.kind !== 'ellipsis') {
    return []
  }
  return ellipsis.indexes.map((index) => ({
    index,
    name: path.value[index]?.name ?? '',
  }))
})
const showingSearch = computed(() => query.value.trim() !== '')
const displayPhase = computed(() => {
  if (!showingSearch.value) {
    return phase.value
  }
  return searchPhase.value === 'idle' ? 'loading' : searchPhase.value
})
const displayEntries = computed(() => (showingSearch.value ? searchEntries.value : entries.value))
const displayError = computed(() => (showingSearch.value ? searchError.value : errorMessage.value))
const files = computed(() => displayEntries.value.filter((entry) => !entry.isFolder))
const allFilesSelected = computed(
  () => files.value.length > 0 && files.value.every((entry) => selectedIds.value.includes(entry.id)),
)
const isInSubfolder = computed(() => path.value.length > 1)
const searchCanRequest = (cache: OneDriveFolderCache | undefined) => {
  if (searchStopped.value) {
    return false
  }
  const loaded = cache?.pages.length ?? 0
  const nextLink = loaded > 0 ? cache?.nextLinks[loaded - 1] : undefined
  return cloudSearchCanRequest(loaded, loaded === 0 || typeof nextLink === 'string', ONEDRIVE_SEARCH_MAX_PAGES)
}
const hasMore = computed(() =>
  showingSearch.value
    ? searchCanRequest(searchCache.value)
    : oneDriveHasMore(folderCache.get(currentFolderId.value)),
)

const isAbortError = (error: unknown) => error instanceof Error && error.name === 'AbortError'

const sizeLabel = (entry: OneDriveDirectoryEntry) =>
  entry.isFolder || entry.size <= 0 ? '' : formatFileSize(entry.size)

const modifiedLabel = (value: string) => formatLocaleDate(value, language.value)

const fileIconSrc = (name: string) => {
  const path = formatFileIconPath(name)
  return path ? joinHostAssetUrl(path) : ''
}

const metaLabel = (entry: OneDriveDirectoryEntry) =>
  [entry.location, modifiedLabel(entry.modifiedAt), sizeLabel(entry)].filter(Boolean).join(' · ')

const clearSelection = () => {
  selectedIds.value = []
}

const exitSelecting = () => {
  isSelecting.value = false
  selectedIds.value = []
}

const fillIfShort = async (folderId: string, serial: number) => {
  await nextTick()
  const scroller = listScroller.value
  if (disposed || serial !== showSerial || !scroller) {
    return
  }
  if (!nearListBottom(scroller)) {
    return
  }
  if (!oneDriveHasMore(folderCache.get(folderId))) {
    return
  }
  await loadNextPage(folderId, serial)
}

const loadNextPage = async (folderId: string, serial: number) => {
  const cache = folderCache.get(folderId)
  if (!oneDriveHasMore(cache) || loadingFolderId === folderId) {
    return
  }
  const url = oneDriveNextPageUrl(folderId, cache)
  if (!url) {
    return
  }
  loadingFolderId = folderId
  if (!cache?.pages.length) {
    phase.value = 'loading'
    errorMessage.value = ''
  } else {
    isLoadingMore.value = true
  }
  const current = new AbortController()
  request?.abort()
  request = current
  try {
    const page = oneDrivePageFromNetdisk(
      await getHostContext().services.oneDrive.list({
        folderId,
        cursor: cache?.pages.length ? url : undefined,
        signal: current.signal,
      }),
    )
    if (disposed || serial !== showSerial || currentFolderId.value !== folderId) {
      return
    }
    const next = storeOneDriveFolderPage(folderCache.get(folderId), page)
    folderCache.set(folderId, next)
    entries.value = oneDriveCachedEntries(next)
    phase.value = 'ready'
  } catch (error) {
    if (disposed || serial !== showSerial || isAbortError(error)) {
      return
    }
    if (!folderCache.get(folderId)?.pages.length) {
      entries.value = []
      if (error instanceof OneDriveAuthError) {
        phase.value = 'authorize'
        return
      }
      errorMessage.value = toErrorMessage(error)
      phase.value = 'error'
    }
  } finally {
    if (loadingFolderId === folderId) {
      loadingFolderId = null
    }
    isLoadingMore.value = false
  }
  if (!disposed && serial === showSerial && phase.value === 'ready') {
    await fillIfShort(folderId, serial)
  }
}

const showCurrentFolder = async () => {
  const serial = ++showSerial
  request?.abort()
  loadingFolderId = null
  const folderId = currentFolderId.value
  const cache = folderCache.get(folderId)
  if (cache && cache.pages.length > 0) {
    entries.value = oneDriveCachedEntries(cache)
    phase.value = 'ready'
    errorMessage.value = ''
    await fillIfShort(folderId, serial)
    return
  }
  entries.value = []
  await loadNextPage(folderId, serial)
}

const popOneFolder = () => {
  if (path.value.length <= 1) {
    return
  }
  path.value = path.value.slice(0, -1)
  exitSelecting()
  ellipsisOpen.value = false
  if (disposed) {
    return
  }
  void showCurrentFolder()
}

const onOpenFolder = (entry: OneDriveDirectoryEntry) => {
  exitSelecting()
  ellipsisOpen.value = false
  const history: HistoryTarget = {}
  path.value = [...path.value, { id: entry.id, name: entry.name, history }]
  pushHistoryState(history, popOneFolder)
  void showCurrentFolder()
}

const onJump = (index: number) => {
  if (index < 0 || index >= path.value.length - 1) {
    return
  }
  const target = path.value[index + 1]?.history
  if (!target) {
    return
  }
  ellipsisOpen.value = false
  historyBack(target)
}

const goUp = () => {
  const current = path.value[path.value.length - 1]
  if (!current?.history) {
    return
  }
  historyBack(current.history)
}

const onHeaderBack = () => {
  if (isInSubfolder.value) {
    goUp()
    return
  }
  emit('close')
}

const toggleFile = (id: string) => {
  if (bookshelf.isImporting) {
    return
  }
  if (selectedIds.value.includes(id)) {
    selectedIds.value = selectedIds.value.filter((item) => item !== id)
    return
  }
  selectedIds.value = [...selectedIds.value, id]
}

const toggleSelectAll = () => {
  if (allFilesSelected.value) {
    clearSelection()
    return
  }
  selectedIds.value = files.value.map((entry) => entry.id)
}

const openSearchedFolder = (entry: OneDriveDirectoryEntry) => {
  const rootChild = path.value[1]
  query.value = ''
  if (rootChild?.history && !rootChild.history.closed) {
    historyBack(rootChild.history)
  }
  onOpenFolder(entry)
}

const onRowClick = (entry: OneDriveDirectoryEntry) => {
  if (entry.isFolder) {
    if (query.value.trim()) {
      openSearchedFolder(entry)
      return
    }
    onOpenFolder(entry)
    return
  }
  if (bookshelf.isImporting) {
    return
  }
  if (!isSelecting.value) {
    isSelecting.value = true
    selectedIds.value = [entry.id]
    return
  }
  toggleFile(entry.id)
}

const onAuthorize = async () => {
  if (isConnecting.value) {
    return
  }
  beginNetdiskOauth({
    usesEmbeddedOauth: hasHostContext() && !!getHostContext().usesEmbeddedOauth,
  })
  isConnecting.value = true
  try {
    const result = await getHostContext().services.oneDrive.connect?.()
    if (result === 'ready') {
      await showCurrentFolder()
      return
    }
    if (result === 'need-login') {
      return
    }
    if (result === 'not-supported') {
      notifier.error(
        t('bookshelf.importOneDriveWorkUnavailable', 'OneDrive for work or school is not available yet.'),
      )
      return
    }
    notifier.error(t('bookshelf.importOneDriveAuthFailed', 'Could not authorize OneDrive. Try again.'))
  } catch (error) {
    notifier.error(toErrorMessage(error))
  } finally {
    releaseUnusedOauthPopup()
    isConnecting.value = false
  }
}

const onImport = async () => {
  const picked: OneDrivePickedFile[] = files.value
    .filter((entry) => selectedIds.value.includes(entry.id))
    .map((entry) => ({ id: entry.id, name: entry.name, size: entry.size }))
  if (picked.length === 0 || bookshelf.isImporting) {
    return
  }
  try {
    const imported = await importOneDriveFiles(
      getHostContext().services.oneDrive,
      'personal',
      picked,
      props.shelfFolderId,
      bookshelfImportFrom(bookshelf, shelfPorts()),
    )
    if (imported.cancelled || imported.failed === 0) {
      if (imported.failed === 0) {
        exitSelecting()
      }
      return
    }
    const message =
      imported.failure === 'auth'
        ? t('bookshelf.importOneDriveAuthFailed', 'Could not authorize OneDrive. Try again.')
        : t('bookshelf.importOneDriveDownloadFailed', 'Could not download from OneDrive.')
    if (imported.failure === 'auth') {
      bookshelf.errorMessage = message
      notifier.error(message)
      phase.value = 'authorize'
      return
    }
    notifier.error(message, { duration: 5000 })
  } catch (error) {
    notifier.error(toErrorMessage(error))
  }
}

const resetSearchResults = () => {
  clearTimeout(searchTimer)
  searchSerial += 1
  searchRequest?.abort()
  searchLoading = false
  searchStopped.value = false
  searchCache.value = undefined
  searchEntries.value = []
  searchError.value = ''
  searchPhase.value = 'idle'
}

const loadSearchPage = async (trimmed: string, serial: number) => {
  const cache = searchCache.value
  if (searchLoading || !searchCanRequest(cache)) {
    return
  }
  const nextLink = cache && cache.pages.length > 0 ? cache.nextLinks[cache.pages.length - 1] : undefined
  searchLoading = true
  if (!cache?.pages.length) {
    searchPhase.value = 'loading'
    searchError.value = ''
  } else {
    isLoadingMore.value = true
  }
  const current = new AbortController()
  searchRequest?.abort()
  searchRequest = current
  let followEmpty = false
  let failed = false
  try {
    const page = oneDrivePageFromNetdisk(
      await getHostContext().services.oneDrive.list({
        keyword: trimmed,
        cursor: nextLink,
        signal: current.signal,
      }),
    )
    if (disposed || serial !== searchSerial || query.value.trim() !== trimmed) {
      return
    }
    const next = storeOneDriveFolderPage(searchCache.value, page)
    searchCache.value = next
    searchEntries.value = oneDriveCachedEntries(next)
    followEmpty = page.entries.length === 0 && searchCanRequest(next)
    searchPhase.value = followEmpty && searchEntries.value.length === 0 ? 'loading' : 'ready'
  } catch (error) {
    if (disposed || serial !== searchSerial || isAbortError(error)) {
      return
    }
    failed = true
    searchStopped.value = true
    followEmpty = false
    if (error instanceof OneDriveAuthError) {
      phase.value = 'authorize'
      return
    }
    if (!searchCache.value?.pages.length) {
      searchEntries.value = []
      searchError.value = toErrorMessage(error)
      searchPhase.value = 'error'
    }
  } finally {
    if (serial === searchSerial) {
      searchLoading = false
      isLoadingMore.value = false
    }
  }
  if (disposed || serial !== searchSerial || failed || searchStopped.value) {
    return
  }
  if (followEmpty) {
    await loadSearchPage(trimmed, serial)
    return
  }
  if (searchPhase.value === 'ready') {
    await nextTick()
    const scroller = listScroller.value
    if (!disposed && serial === searchSerial && scroller && nearListBottom(scroller) && searchCanRequest(searchCache.value)) {
      await loadSearchPage(trimmed, serial)
    }
  }
}

const loadSearch = async (trimmed: string) => {
  const serial = ++searchSerial
  searchStopped.value = false
  searchCache.value = undefined
  searchEntries.value = []
  await loadSearchPage(trimmed, serial)
}

watch(query, (value, previous) => {
  const trimmed = value.trim()
  if (trimmed === (previous ?? '').trim()) {
    return
  }
  exitSelecting()
  resetSearchResults()
  if (!trimmed) {
    return
  }
  searchPhase.value = 'loading'
  searchTimer = setTimeout(() => {
    void loadSearch(trimmed)
  }, SEARCH_DELAY)
})

const onRetry = () => {
  if (showingSearch.value) {
    void loadSearch(query.value.trim())
    return
  }
  folderCache.delete(currentFolderId.value)
  void showCurrentFolder()
}

const maybeLoadMore = (element: HTMLElement | null) => {
  if (!element || !nearListBottom(element) || bookshelf.isImporting) {
    return
  }
  if (showingSearch.value) {
    if (displayPhase.value !== 'ready' || !searchCanRequest(searchCache.value)) {
      return
    }
    void loadSearchPage(query.value.trim(), searchSerial)
    return
  }
  if (phase.value !== 'ready') {
    return
  }
  void loadNextPage(currentFolderId.value, showSerial)
}

const onListScroll = () => {
  maybeLoadMore(listScroller.value)
}

watch(listScroller, (element, previous) => {
  previous?.removeEventListener('scroll', onListScroll)
  if (!element) {
    return
  }
  element.addEventListener('scroll', onListScroll, { passive: true })
  maybeLoadMore(element)
})

onMounted(async () => {
  try {
    const token = await getHostContext().services.netdiskCredentials.readAccessToken('microsoft')
    if (token) {
      await showCurrentFolder()
      return
    }
  } catch {
    // Show the authorize action when the token cannot be read.
  }
  phase.value = 'authorize'
})

onBeforeUnmount(() => {
  disposed = true
  showSerial += 1
  searchSerial += 1
  clearTimeout(searchTimer)
  request?.abort()
  searchRequest?.abort()
  listScroller.value?.removeEventListener('scroll', onListScroll)
  const rootChild = path.value[1]
  if (rootChild?.history && !rootChild.history.closed) {
    historyBack(rootChild.history)
  }
  folderCache.clear()
})
</script>

<template>
  <div
    class="relative flex min-h-0 flex-1 flex-col"
    data-id="bookshelf-onedrive-browser"
  >
    <div class="flex shrink-0 items-center gap-1 border-b px-2 py-2">
      <div
        v-if="isSelecting"
        class="flex min-w-0 flex-1 items-center justify-center gap-4"
        data-id="bookshelf-onedrive-selection"
      >
        <Button
          type="button"
          size="sm"
          variant="ghost"
          class="bg-muted px-2 text-muted-foreground hover:bg-accent hover:text-foreground"
          data-id="bookshelf-onedrive-cancel"
          @click="exitSelecting"
        >
          {{ t('bookshelf.cancel', 'Cancel') }}
        </Button>
        <span class="px-2 text-xs text-muted-foreground">
          {{ t('bookshelf.selectedCount', '{count} selected', { count: selectedIds.length }) }}
        </span>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          class="bg-muted px-2 text-muted-foreground hover:bg-accent hover:text-foreground"
          data-id="bookshelf-onedrive-select-all"
          :disabled="files.length === 0 || bookshelf.isImporting"
          @click="toggleSelectAll"
        >
          {{ t('bookshelf.selectAll', 'Select all') }}
        </Button>
      </div>
      <template v-else>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          data-id="bookshelf-onedrive-up"
          :title="
            isInSubfolder
              ? t('bookshelf.importOneDriveUp', 'Parent folder')
              : t('bookshelf.importBack', 'Back')
          "
          :disabled="bookshelf.isImporting"
          @click="onHeaderBack"
        >
          <ArrowLeft class="size-4 rtl:-scale-x-100" />
        </Button>
        <div class="min-w-0 flex-1">
          <nav
            class="relative flex min-w-0 items-center gap-1 overflow-x-auto text-sm"
            :aria-label="t('bookshelf.importOneDrivePath', 'Folder path')"
          >
            <template
              v-for="(item, viewIndex) in crumbViews"
              :key="item.kind === 'ellipsis' ? 'ellipsis' : item.index"
            >
              <span
                v-if="viewIndex > 0"
                class="text-muted-foreground"
              >/</span>
              <button
                v-if="item.kind === 'ellipsis'"
                class="rounded px-1 py-0.5 text-muted-foreground hover:bg-accent"
                type="button"
                data-id="bookshelf-onedrive-ellipsis"
                @click="ellipsisOpen = !ellipsisOpen"
              >
                …
              </button>
              <button
                v-else
                class="max-w-40 truncate rounded px-1 py-0.5 hover:bg-accent disabled:pointer-events-none"
                :class="item.current ? 'font-medium text-foreground' : 'text-muted-foreground'"
                type="button"
                :disabled="item.current || bookshelf.isImporting"
                :data-id="`bookshelf-onedrive-crumb-${item.index}`"
                @click="onJump(item.index)"
              >
                {{ item.name }}
              </button>
            </template>
            <div
              v-if="ellipsisOpen && hiddenCrumbs.length > 0"
              class="absolute start-0 top-full z-30 mt-1 flex max-h-48 min-w-40 flex-col overflow-y-auto rounded-md border bg-popover p-1 shadow-md"
              data-id="bookshelf-onedrive-ellipsis-menu"
            >
              <button
                v-for="crumb in hiddenCrumbs"
                :key="crumb.index"
                class="truncate rounded px-2 py-1.5 text-start text-sm hover:bg-accent"
                type="button"
                @click="onJump(crumb.index)"
              >
                {{ crumb.name }}
              </button>
            </div>
          </nav>
          <p
            v-if="destinationLabel"
            class="truncate px-1 text-xs text-muted-foreground"
            data-id="bookshelf-onedrive-destination"
          >
            {{ destinationLabel }}
          </p>
        </div>
      </template>
      <Button
        v-if="isInSubfolder && !isSelecting"
        type="button"
        size="icon-sm"
        variant="ghost"
        data-id="bookshelf-onedrive-leave"
        :title="t('bookshelf.importOneDriveLeave', 'Leave OneDrive')"
        :disabled="bookshelf.isImporting"
        @click="emit('close')"
      >
        <X class="size-4" />
      </Button>
    </div>

    <CloudFileSearch
      v-if="phase !== 'authorize'"
      v-model="query"
      :placeholder="t('bookshelf.importCloudSearch', 'Search your files')"
      :disabled="bookshelf.isImporting || isSelecting"
    />

    <div
      v-if="phase === 'authorize'"
      class="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center"
      data-id="bookshelf-onedrive-authorize"
    >
      <p class="text-sm text-muted-foreground">
        {{ t('bookshelf.importOneDriveAuthorizeHint', 'Authorize OneDrive to browse your files.') }}
      </p>
      <Button
        type="button"
        data-id="bookshelf-onedrive-authorize-button"
        :disabled="isConnecting"
        @click="onAuthorize"
      >
        {{ t('bookshelf.importOneDriveAuthorize', 'Authorize OneDrive') }}
      </Button>
    </div>

    <div
      v-else
      ref="listScroller"
      :class="[
        'min-h-0 flex-1 overflow-auto overscroll-contain',
        THIN_SCROLLBAR_CLASS,
        isSelecting ? 'pb-24' : '',
      ]"
    >
      <div
        v-if="displayPhase === 'loading'"
        class="flex justify-center px-3 py-8 text-muted-foreground"
      >
        <LoaderCircle class="size-5 animate-spin" />
      </div>
      <div
        v-else-if="displayPhase === 'error'"
        class="px-3 py-8 text-center"
      >
        <p class="text-sm text-muted-foreground">{{ displayError }}</p>
        <Button
          class="mt-3"
          type="button"
          size="sm"
          variant="outline"
          data-id="bookshelf-onedrive-retry"
          @click="onRetry"
        >
          {{ t('bookshelf.importOneDriveRetry', 'Try again') }}
        </Button>
      </div>
      <p
        v-else-if="displayEntries.length === 0"
        class="px-3 py-8 text-center text-sm text-muted-foreground"
        data-id="bookshelf-onedrive-empty"
      >
        {{
          showingSearch
            ? t('bookshelf.importCloudSearchEmpty', 'No matching books.')
            : t('bookshelf.importOneDriveEmpty', 'This folder has no books.')
        }}
      </p>
      <div v-else>
        <button
          v-for="entry in displayEntries"
          :key="entry.id"
          class="flex w-full items-start gap-3 px-3 py-2.5 text-start hover:bg-accent disabled:pointer-events-none"
          type="button"
          :disabled="bookshelf.isImporting"
          :data-id="`bookshelf-onedrive-row-${entry.id}`"
          @click="onRowClick(entry)"
        >
          <span class="mt-0.5 flex size-6 shrink-0 items-center justify-center">
            <Folder
              v-if="entry.isFolder"
              class="size-5 text-muted-foreground"
            />
            <img
              v-else-if="fileIconSrc(entry.name)"
              :src="fileIconSrc(entry.name)"
              alt=""
              class="size-5 object-contain"
            />
            <FileText
              v-else
              class="size-5 text-muted-foreground"
            />
          </span>
          <span class="min-w-0 flex-1">
            <span class="line-clamp-2 text-sm leading-5">{{ entry.name }}</span>
            <span
              v-if="metaLabel(entry) || (isSelecting && !entry.isFolder)"
              class="mt-0.5 flex items-center gap-2 min-h-5"
            >
              <span
                v-if="metaLabel(entry)"
                class="min-w-0 flex-1 truncate text-xs leading-4 text-muted-foreground"
              >
                {{ metaLabel(entry) }}
              </span>
              <span
                v-if="isSelecting && !entry.isFolder"
                class="ms-auto flex size-5 shrink-0 items-center justify-center rounded-full shadow-sm"
                :class="
                  selectedIds.includes(entry.id)
                    ? 'bg-brand-primary text-brand-primary-foreground'
                    : 'bg-white text-muted-foreground'
                "
              >
                <Check
                  v-if="selectedIds.includes(entry.id)"
                  class="size-3"
                  stroke-width="2.5"
                />
                <span
                  v-else
                  class="size-4 rounded-full border border-muted-foreground/50"
                />
              </span>
            </span>
          </span>
        </button>
        <div
          v-if="hasMore"
          class="flex h-12 items-center justify-center text-muted-foreground"
          data-id="bookshelf-onedrive-more"
        >
          <LoaderCircle
            v-if="isLoadingMore"
            class="size-4 animate-spin"
          />
        </div>
      </div>
    </div>

    <div
      v-if="isSelecting && phase !== 'authorize'"
      class="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[calc(var(--safe-gutter)+var(--safe-b))] pt-2"
    >
      <Button
        type="button"
        variant="ghost"
        class="onedrive-batch-bar pointer-events-auto h-auto min-w-32 gap-1.5 rounded-full border bg-popover/95 px-4 py-3 text-popover-foreground shadow-[0_-8px_24px_rgba(0,0,0,0.12)] backdrop-blur-sm hover:bg-accent"
        data-id="bookshelf-onedrive-import"
        :disabled="selectedIds.length === 0 || bookshelf.isImporting || displayPhase !== 'ready'"
        @click="onImport"
      >
        <Plus class="size-4" />
        {{ t('bookshelf.importOneDriveImport', 'Import') }}
      </Button>
    </div>
  </div>
</template>

<style scoped>
.onedrive-batch-bar {
  animation: onedrive-batch-bar-up 0.24s cubic-bezier(0.4, 0, 0.2, 1);
}

@keyframes onedrive-batch-bar-up {
  from {
    transform: translateY(100%);
    opacity: 0;
  }
}
</style>
