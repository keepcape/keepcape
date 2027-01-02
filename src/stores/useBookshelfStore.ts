import { defineStore } from 'pinia'
import { computed, markRaw, ref, shallowRef } from 'vue'
import { EventNames, type Reader } from '@foxycape/core/kernal'
import { getExtension } from '@foxycape/core/kernal/common/path'
import { asBookSyncScope, isBookInSyncSet } from '@/cloud'
import { UserEventNames } from '@/user'
import type { IBookshelfPorts } from '@/bookshelf/IBookshelfPorts'
import { TableNames } from '@/storage/TableNames'
import type { StorageOrigin } from '@/storage/IStorage'
import type { TableDataChangeAction, TableDataChangePayload } from '@/storage/tableChange'
import { hasSyncedFile, syncedFileSize } from '@/bookshelf/syncStatus'
import { migratePrefKey } from '@/lib/prefKeys'
import { toErrorMessage } from '@/lib/toErrorMessage'
import type { DirectoryHandle, FileHandle } from '@/fileVisitor'
import { toBookshelfItem } from '@/bookshelf/bookshelfItem'
import { ColdStartReadingStore, pickStoredColdStart } from '@/bookshelf/coldStartReading'
import { formatCatalogExtensions } from '@/mediaTypes/formatCatalog'
import { chooseBookDirectories, chooseBookFiles, getBookFileName } from '@/bookshelf/chooseBookFiles'
import { walkImportFolderTree } from '@/bookshelf/importFolderTree'
import { CoverCache } from '@/bookshelf/cover/CoverCache'
import { CoverExtractQueue } from '@/bookshelf/cover/CoverExtractQueue'
import { isRemoteOnlyBook } from '@/bookshelf/remoteOnlyBook'
import { markExtractPending, settleExtract } from '@/resource/pendingExtract'
import {
  COVER_IMAGE_SIZE,
  displayCoverSrc,
  isExtractingCover,
  needsCoverExtract,
  needsResourceExtract,
} from '@/resource'
import { blobToDataUrl } from '@/bookshelf/cover/blobToDataUrl'
import type { CoverExtractResult } from '@/bookshelf/cover/extractResourceCover'
import {
  indexAllowSync,
  lookupAllowSync,
  patchResourceSettings,
} from '@/storage/resourceSettings'
import { SpineTextsFileStore } from '@/services/texts/SpineTextsFileStore'
import { purgeBookData } from '@/bookshelf/purgeBookData'
import { CacheEventNames } from '@/cache'
import { composeRemoteCachePath } from '@/cache/remoteCachePath'
import { isShelfAddableSource } from '@/bookshelf/fileHandle'
import { openBookshelfResource, openWorkspaceSource } from '@/bookshelf/openBookshelfResource'
import { restoreDownloadedUrlBook } from '@/bookshelf/import/importBookFromUrl'
import { isProvisionalSimpleId } from '@/resource'
import {
  adoptProvisionalBookData,
  discardProvisionalBookData,
  sampleShelfSimpleId,
} from '@/bookshelf/settleProvisionalSimpleId'
import {
  ALL_FOLDER_ID,
  UNCATEGORIZED_FOLDER_ID,
  resourceKey,
  type BookshelfDisplayMode,
  type BookshelfFolder,
  type BookshelfReadStatus,
  type BookshelfShelfFilter,
  type BookshelfSortField,
  type BookshelfSortType,
  type BookshelfItem,
  type ImportProgress,
  type ManualReadStatus,
  type MarkAllowSyncResult,
  type RecommendedBook,
  type Resource,
  type ResourceSource,
  type ResourceCover,
  type SetAllowSyncResult,
} from '@/bookshelf/types'
import { upsertResourceInList } from '@/bookshelf/upsertResourceInList'
import { filterBookshelfResources, matchesBookshelfKeyword, matchesPreFolderFilters } from '@/bookshelf/bookshelfFilters'
import {
  clampFolderTreeWidth,
  clampResourceDetailWidth,
  FOLDER_TREE_WIDTH,
  RESOURCE_DETAIL_WIDTH,
} from '@/bookshelf/bookshelfLayout'
import {
  buildFolderTree,
  collectDescendantIds,
  countMatchingBooksByFolder,
  defaultExpandedFolderIds,
  nextFolderSortOrder,
  planFolderMove,
  type FolderDropPosition,
} from '@/bookshelf/folderTree'
import {
  hasUsefulAiMetadata,
  isAiMetadataErrorLimitReached,
  shouldAutoEnrichAiMetadata,
  type AiMetadataFailKind,
  type AiMetadataJob,
  type AiMetadataJobPhase,
} from '@/bookshelf/aiMetadata/aiMetadata'
import { resolveUsableAiModel } from '@/ai/llm/usableAiModel'
import {
  extractAiMetadata,
  type ExtractAiMetadataDeps,
} from '@/bookshelf/aiMetadata/extractAiMetadata'

const PREFS_KEY = migratePrefKey('foxycape.bookshelf.prefs', 'keepcape.bookshelf.prefs')
const SORT_FIELDS: readonly BookshelfSortField[] = [
  'lastReadDate',
  'importDate',
  'progress',
  'fileName',
  'title',
]
const READ_STATUSES: readonly BookshelfReadStatus[] = ['all', 'unread', 'reading', 'read']
const SHELF_FILTERS: readonly BookshelfShelfFilter[] = [
  'all',
  'unread',
  'reading',
  'read',
  'synced',
  'unsynced',
  'recent',
]
type BookshelfLibraryFilter = Exclude<BookshelfShelfFilter, 'recent'>
const LIBRARY_FILTERS: readonly BookshelfLibraryFilter[] = [
  'all',
  'unread',
  'reading',
  'read',
  'synced',
  'unsynced',
]
const ALLOWED_COVER_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.bmp'])

type BookshelfPrefs = {
  displayMode: BookshelfDisplayMode
  sortField: BookshelfSortField
  sortType: BookshelfSortType
  listMultiColumn: boolean
  shelfFilter: BookshelfShelfFilter
  libraryShelfFilter: BookshelfLibraryFilter
  selectedFolderId: string
  showSyncBadge: boolean
  showContinueReading: boolean
  continueReadingDismissHintShown: boolean
  folderSwipeHintShown: boolean
  folderReorderHintShown: boolean
  folderTreeWidth: number
  isFolderDrawerOpen: boolean
  isResourceDetailPinned: boolean
  resourceDetailWidth: number
  autoEnrichBookDetails: boolean
}

const DEFAULT_PREFS: BookshelfPrefs = {
  displayMode: 'grid',
  sortField: 'lastReadDate',
  sortType: 'desc',
  listMultiColumn: true,
  shelfFilter: 'all',
  libraryShelfFilter: 'all',
  selectedFolderId: ALL_FOLDER_ID,
  showSyncBadge: true,
  showContinueReading: true,
  continueReadingDismissHintShown: false,
  folderSwipeHintShown: false,
  folderReorderHintShown: false,
  folderTreeWidth: FOLDER_TREE_WIDTH,
  isFolderDrawerOpen: false,
  isResourceDetailPinned: true,
  resourceDetailWidth: RESOURCE_DETAIL_WIDTH,
  autoEnrichBookDetails: false,
}

const isSortField = (value: unknown): value is BookshelfSortField =>
  typeof value === 'string' && SORT_FIELDS.includes(value as BookshelfSortField)

const isReadStatus = (value: unknown): value is BookshelfReadStatus =>
  typeof value === 'string' && READ_STATUSES.includes(value as BookshelfReadStatus)

const isShelfFilter = (value: unknown): value is BookshelfShelfFilter =>
  typeof value === 'string' && SHELF_FILTERS.includes(value as BookshelfShelfFilter)

const isLibraryFilter = (value: unknown): value is BookshelfLibraryFilter =>
  typeof value === 'string' && LIBRARY_FILTERS.includes(value as BookshelfLibraryFilter)

const resolveLibraryShelfFilter = (
  parsed: Partial<BookshelfPrefs>,
  shelfFilter: BookshelfShelfFilter,
): BookshelfLibraryFilter => {
  if (isLibraryFilter(parsed.libraryShelfFilter)) {
    return parsed.libraryShelfFilter
  }
  return shelfFilter === 'recent' ? 'all' : shelfFilter
}

const resolveShelfFilter = (
  parsed: Partial<BookshelfPrefs> & { readStatus?: unknown; onlyUnsynced?: unknown },
): BookshelfShelfFilter => {
  if (isShelfFilter(parsed.shelfFilter)) {
    return parsed.shelfFilter
  }
  if (parsed.onlyUnsynced === true) {
    return 'unsynced'
  }
  if (isReadStatus(parsed.readStatus)) {
    return parsed.readStatus
  }
  return DEFAULT_PREFS.shelfFilter
}

const readPrefs = (): BookshelfPrefs => {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) {
      return { ...DEFAULT_PREFS }
    }
    const parsed = JSON.parse(raw) as Partial<BookshelfPrefs>
    return {
      displayMode: parsed.displayMode === 'list' ? 'list' : 'grid',
      sortField: isSortField(parsed.sortField) ? parsed.sortField : DEFAULT_PREFS.sortField,
      sortType: parsed.sortType === 'asc' ? 'asc' : 'desc',
      listMultiColumn: parsed.listMultiColumn !== false,
      shelfFilter: resolveShelfFilter(parsed),
      libraryShelfFilter: resolveLibraryShelfFilter(parsed, resolveShelfFilter(parsed)),
      selectedFolderId:
        typeof parsed.selectedFolderId === 'string' && parsed.selectedFolderId
          ? parsed.selectedFolderId
          : DEFAULT_PREFS.selectedFolderId,
      showSyncBadge: parsed.showSyncBadge !== false,
      showContinueReading: parsed.showContinueReading !== false,
      continueReadingDismissHintShown: parsed.continueReadingDismissHintShown === true,
      folderSwipeHintShown: parsed.folderSwipeHintShown === true,
      folderReorderHintShown: parsed.folderReorderHintShown === true,
      folderTreeWidth: clampFolderTreeWidth(
        typeof parsed.folderTreeWidth === 'number' ? parsed.folderTreeWidth : DEFAULT_PREFS.folderTreeWidth,
      ),
      isFolderDrawerOpen: parsed.isFolderDrawerOpen === true,
      isResourceDetailPinned: parsed.isResourceDetailPinned !== false,
      resourceDetailWidth: clampResourceDetailWidth(
        typeof parsed.resourceDetailWidth === 'number' ? parsed.resourceDetailWidth : DEFAULT_PREFS.resourceDetailWidth,
      ),
      autoEnrichBookDetails: parsed.autoEnrichBookDetails === true,
    }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

const writePrefs = (prefs: BookshelfPrefs) => {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // ignore quota / private-mode failures
  }
}

const getOwnerId = async (ports: IBookshelfPorts) => ports.owner.getOwnerId()

const chooseBookPorts = (ports: IBookshelfPorts) => ({
  fileVisitor: ports.fileVisitor,
  supportChooseDirectories: ports.supportChooseDirectories,
})

const urlBookPorts = (ports: IBookshelfPorts) => ({
  device: ports.device,
  fileVisitor: ports.fileVisitor,
  httpClient: ports.httpClient,
  fileImporter: ports.fileImporter,
})

const getResourceStore = (ports: IBookshelfPorts) => ports.storage.resource

const getCoverStore = (ports: IBookshelfPorts) => ports.storage.cover

const getFolderStore = (ports: IBookshelfPorts) => ports.storage.folder

const getKv = (ports: IBookshelfPorts) => ports.storage?.kv

const rememberReading = async (
  ports: IBookshelfPorts,
  resource: Pick<BookshelfItem, 'simpleId' | 'progress' | 'lastReadDate' | 'manualReadStatus'>,
) => {
  const kv = getKv(ports)
  if (!kv) {
    return
  }
  try {
    await new ColdStartReadingStore(kv).apply(await getOwnerId(ports), resource)
  } catch {
    // The next full shelf load rewrites the index.
  }
}

const forgetReading = async (ports: IBookshelfPorts, simpleId?: string) => {
  const id = simpleId?.trim()
  const kv = getKv(ports)
  if (!kv || !id) {
    return
  }
  try {
    await new ColdStartReadingStore(kv).remove(await getOwnerId(ports), id)
  } catch {
    // The next full shelf load rewrites the index.
  }
}

const rewriteReading = async (ports: IBookshelfPorts, items: readonly BookshelfItem[]) => {
  const kv = getKv(ports)
  if (!kv) {
    return
  }
  try {
    await new ColdStartReadingStore(kv).rewrite(await getOwnerId(ports), items)
  } catch {
    // Shelf contents are already in memory; the index retries on the next load.
  }
}

const compareText = (left: string, right: string) => left.localeCompare(right)

const sortNumber = (item: BookshelfItem, sortField: BookshelfSortField) => {
  if (sortField === 'lastReadDate') {
    return item.lastReadDate ?? 0
  }
  if (sortField === 'importDate' || sortField === 'progress') {
    return item[sortField] ?? 0
  }
  return 0
}

const compareByField = (
  a: BookshelfItem,
  b: BookshelfItem,
  sortField: BookshelfSortField,
  direction: number,
) => {
  if (
    sortField === 'lastReadDate' ||
    sortField === 'importDate' ||
    sortField === 'progress'
  ) {
    const left = sortNumber(a, sortField)
    const right = sortNumber(b, sortField)
    if (left === right) {
      return 0
    }
    return left < right ? -direction : direction
  }
  const left = (a[sortField] ?? '').toString()
  const right = (b[sortField] ?? '').toString()
  return compareText(left, right) * direction
}

const compareResources = (
  a: BookshelfItem,
  b: BookshelfItem,
  sortField: BookshelfSortField,
  sortType: BookshelfSortType,
) => {
  const direction = sortType === 'asc' ? 1 : -1
  const primary = compareByField(a, b, sortField, direction)
  if (primary !== 0 || sortField === 'importDate') {
    return primary
  }
  return compareByField(a, b, 'importDate', direction)
}

const notifyCacheBytesChanged = (ports: IBookshelfPorts) => {
  ports.events?.emit(CacheEventNames.BytesChanged)
}

export const useBookshelfStore = defineStore('bookshelf', () => {
  const initialPrefs = readPrefs()
  const resources = shallowRef<BookshelfItem[]>([])
  const coverCache = new CoverCache()
  const coverEpoch = ref(0)
  const extractingSimpleId = ref('')
  const keyword = ref('')
  const isShelfSearchOpen = ref(false)
  const isLoading = ref(false)
  const hasLoaded = ref(false)
  const isImporting = ref(false)
  const isImportCancelled = ref(false)
  const importProgress = ref<ImportProgress | null>(null)
  const isImportPanelOpen = ref(false)
  const importPanelFolderId = ref<string | null>(null)
  const externalShelfOffer = shallowRef<{
    handle: FileHandle
    fileName: string
    simpleId: string
    tabId?: string
  } | null>(null)
  const isAddingExternalToShelf = ref(false)
  let pendingExternalOpen: { handle: FileHandle; fileName?: string } | null = null
  const errorMessage = ref('')
  const displayMode = ref<BookshelfDisplayMode>(initialPrefs.displayMode)
  const sortField = ref<BookshelfSortField>(initialPrefs.sortField)
  const sortType = ref<BookshelfSortType>(initialPrefs.sortType)
  const listMultiColumn = ref(initialPrefs.listMultiColumn)
  const shelfFilter = ref<BookshelfShelfFilter>(initialPrefs.shelfFilter)
  const libraryShelfFilter = ref<BookshelfLibraryFilter>(initialPrefs.libraryShelfFilter)
  const selectedFolderId = ref(initialPrefs.selectedFolderId)
  const showSyncBadge = ref(initialPrefs.showSyncBadge)
  const showContinueReading = ref(initialPrefs.showContinueReading)
  const continueReadingDismissHintShown = ref(initialPrefs.continueReadingDismissHintShown)
  const folderSwipeHintShown = ref(initialPrefs.folderSwipeHintShown)
  const folderReorderHintShown = ref(initialPrefs.folderReorderHintShown)
  const folderTreeWidth = ref(initialPrefs.folderTreeWidth)
  const folders = ref<BookshelfFolder[]>([])
  const expandedFolderIds = ref<string[]>([])
  const isFolderDrawerOpen = ref(initialPrefs.isFolderDrawerOpen)
  const isMobileFolderSheetOpen = ref(false)
  const isMobileFolderBrowse = ref(false)
  let shelfFilterBeforeFolderBrowse: BookshelfShelfFilter | null = null
  const isResourceDetailPinned = ref(initialPrefs.isResourceDetailPinned)
  const resourceDetailWidth = ref(initialPrefs.resourceDetailWidth)
  const autoEnrichBookDetails = ref(initialPrefs.autoEnrichBookDetails)
  const isAutoEnrichSettingsOpen = ref(false)
  const aiMetadataJob = ref<AiMetadataJob | null>(null)
  const didInitExpand = ref(false)
  const isEditing = ref(false)
  const selectedIds = ref<string[]>([])
  const detailKey = ref('')
  let importKeepsUserFilter = false

  const persistPrefs = () => {
    writePrefs({
      displayMode: displayMode.value,
      sortField: sortField.value,
      sortType: sortType.value,
      listMultiColumn: listMultiColumn.value,
      shelfFilter: shelfFilter.value,
      libraryShelfFilter: libraryShelfFilter.value,
      selectedFolderId: selectedFolderId.value,
      showSyncBadge: showSyncBadge.value,
      showContinueReading: showContinueReading.value,
      continueReadingDismissHintShown: continueReadingDismissHintShown.value,
      folderSwipeHintShown: folderSwipeHintShown.value,
      folderReorderHintShown: folderReorderHintShown.value,
      folderTreeWidth: folderTreeWidth.value,
      isFolderDrawerOpen: isFolderDrawerOpen.value,
      isResourceDetailPinned: isResourceDetailPinned.value,
      resourceDetailWidth: resourceDetailWidth.value,
      autoEnrichBookDetails: autoEnrichBookDetails.value,
    })
  }

  const resolvedFolderId = computed(() => {
    const id = selectedFolderId.value
    if (id === ALL_FOLDER_ID || id === UNCATEGORIZED_FOLDER_ID) {
      return id
    }
    if (folders.value.some((folder) => folder.id === id)) {
      return id
    }
    return ALL_FOLDER_ID
  })

  const selectedFolderDescendantIds = computed(() => {
    const id = resolvedFolderId.value
    if (id === ALL_FOLDER_ID || id === UNCATEGORIZED_FOLDER_ID) {
      return new Set<string>()
    }
    return collectDescendantIds(folders.value, id)
  })

  const userSessionTick = ref(0)
  let unsubscribeUserSession: (() => void) | undefined

  const bindUserSession = (ports: IBookshelfPorts) => {
    unsubscribeUserSession?.()
    unsubscribeUserSession = ports.userSession?.subscribe(() => {
      userSessionTick.value += 1
    })
  }

  const bookSyncScope = computed(() => {
    void userSessionTick.value
    return asBookSyncScope(
      (shelfEventPorts ?? coverExtractPorts)?.userSession?.getCurrentUser()?.bookSyncScope,
    )
  })

  const preFolderMatchedResources = computed(() =>
    resources.value.filter((item) =>
      matchesPreFolderFilters(item, keyword.value, shelfFilter.value, bookSyncScope.value),
    ),
  )

  const folderTree = computed(() =>
    buildFolderTree(
      folders.value,
      countMatchingBooksByFolder(preFolderMatchedResources.value),
      false,
    ),
  )

  const sortShelfResources = (matched: readonly BookshelfItem[], filter: BookshelfShelfFilter) => {
    const sorted = [...matched]
    if (filter === 'recent') {
      sorted.sort((left, right) => (right.importDate ?? 0) - (left.importDate ?? 0))
      return sorted
    }
    sorted.sort((left, right) => compareResources(left, right, sortField.value, sortType.value))
    return sorted
  }

  const resourcesForShelfFilter = (filter: BookshelfShelfFilter) =>
    sortShelfResources(
      filterBookshelfResources(
        resources.value,
        keyword.value,
        filter,
        resolvedFolderId.value,
        selectedFolderDescendantIds.value,
        bookSyncScope.value,
      ),
      filter,
    )

  const activeLibraryFilter = computed(() =>
    isLibraryFilter(shelfFilter.value) ? shelfFilter.value : libraryShelfFilter.value,
  )

  const libraryResources = computed(() => resourcesForShelfFilter(activeLibraryFilter.value))

  const importedResources = computed(() => resourcesForShelfFilter('recent'))

  const filteredResources = computed(() => {
    if (isShelfSearchOpen.value) {
      return sortShelfResources(
        resources.value.filter((item) => matchesBookshelfKeyword(item, keyword.value)),
        'all',
      )
    }
    return shelfFilter.value === 'recent' ? importedResources.value : libraryResources.value
  })

  const isInitialLoading = computed(() => !hasLoaded.value)
  const selectedCount = computed(() => selectedIds.value.length)
  const isSelectAll = computed(() => {
    const items = filteredResources.value
    if (items.length === 0) {
      return false
    }
    const selected = new Set(selectedIds.value)
    return items.every((item) => selected.has(resourceKey(item)))
  })

  const matchesShelfItem = (
    item: BookshelfItem,
    resource: Pick<BookshelfItem, 'simpleId'>,
  ) => Boolean(resource.simpleId) && item.simpleId === resource.simpleId

  const hasResource = (resource: Pick<BookshelfItem, 'simpleId'>) =>
    resources.value.some((item) => matchesShelfItem(item, resource))

  const asChangedResource = (value: unknown): Resource | undefined => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return undefined
    }
    return value as Resource
  }

  const bumpCoverEpoch = () => {
    coverEpoch.value += 1
  }

  const commitListItem = (item: Resource | BookshelfItem) => {
    const next = toBookshelfItem(item)
    const previous = resources.value.find((row) => matchesShelfItem(row, next))
    if (previous?.allowSync === true || previous?.allowSync === false) {
      next.allowSync = previous.allowSync
    }
    if (previous?.filePath && !Object.prototype.hasOwnProperty.call(item, 'filePath')) {
      next.filePath = previous.filePath
    }
    if (previous?.customFileId && !Object.prototype.hasOwnProperty.call(item, 'customFileId')) {
      next.customFileId = previous.customFileId
    }
    resources.value = upsertResourceInList(resources.value, markRaw(next))
  }

  const loadFullResource = async (ports: IBookshelfPorts, item: Pick<BookshelfItem, 'simpleId'>) => {
    const store = getResourceStore(ports)
    const simpleId = item.simpleId
    if (!store || !simpleId) {
      return undefined
    }
    return store.getBySimpleId(await getOwnerId(ports), simpleId)
  }

  const applyCoverExtractResult = (result: CoverExtractResult) => {
    if (!hasResource(result.resource)) {
      return
    }
    commitListItem(result.resource)
    const simpleId = result.cover?.simpleId || result.resource.simpleId
    if (!simpleId || !result.cover) {
      return
    }
    const src = displayCoverSrc(result.cover)
    if (src && coverCache.has(simpleId)) {
      coverCache.set(simpleId, src)
      bumpCoverEpoch()
    }
  }

  let coverExtractPorts: IBookshelfPorts | undefined
  let shelfEventPorts: IBookshelfPorts | undefined
  const coverQueue = new CoverExtractQueue<BookshelfItem>(
    (item) => item.simpleId ?? '',
    needsResourceExtract,
    async (item) => {
      const ports = coverExtractPorts
      if (!ports) {
        return
      }
      const latest = resources.value.find((resource) => resource.simpleId === item.simpleId)
      if (!latest || !needsResourceExtract(latest)) {
        return
      }
      const full = await loadFullResource(ports, latest)
      if (!full || coverQueue.isCancelled(latest.simpleId ?? '') || !hasResource(latest)) {
        return
      }
      const { extractResourceCover } = await import('@/bookshelf/cover/extractResourceCover')
      const result = await extractResourceCover(full, undefined, ports)
      const simpleId = latest.simpleId ?? ''
      if (!simpleId || coverQueue.isCancelled(simpleId) || !hasResource(latest)) {
        return
      }
      if (result.resource === full) {
        // Skipped. A sync may have filled this book in meanwhile.
        return
      }
      applyCoverExtractResult(result)
    },
    (key) => {
      extractingSimpleId.value = key ?? ''
    },
    (key, isPending) => (isPending ? markExtractPending(key) : settleExtract(key)),
  )

  const enqueueCoverExtract = (ports: IBookshelfPorts, items: readonly BookshelfItem[]) => {
    coverExtractPorts = ports
    bindUserSession(ports)
    coverQueue.enqueue(items.filter(needsResourceExtract))
  }

  const markLoaded = () => {
    hasLoaded.value = true
  }

  let resourcesLoad: Promise<void> | undefined

  const loadResourcesNow = async (ports: IBookshelfPorts) => {
    bindShelfEvents(ports)
    const store = getResourceStore(ports)
    if (!store) {
      resources.value = []
      markLoaded()
      return
    }
    isLoading.value = true
    try {
      const listed = (await store.list(await getOwnerId(ports))).map((item) => toBookshelfItem(item))
      resources.value = (await withAllowSync(ports, listed)).map((item) => markRaw(item))
      enqueueCoverExtract(ports, resources.value)
      await loadFolders(ports)
      await rewriteReading(ports, resources.value)
    } finally {
      isLoading.value = false
      markLoaded()
    }
  }

  const loadResources = (ports: IBookshelfPorts) => {
    if (resourcesLoad) {
      return resourcesLoad
    }
    const run = loadResourcesNow(ports)
    resourcesLoad = run.finally(() => {
      resourcesLoad = undefined
    })
    return resourcesLoad
  }

  const readColdStartResume = async (ports: IBookshelfPorts) => {
    const kv = getKv(ports)
    if (!kv) {
      return null
    }
    try {
      const entries = await new ColdStartReadingStore(kv).read(await getOwnerId(ports))
      return pickStoredColdStart(entries, Date.now())
    } catch {
      return null
    }
  }

  const applyDefaultExpand = (items: BookshelfFolder[]) => {
    if (didInitExpand.value) {
      return
    }
    expandedFolderIds.value = defaultExpandedFolderIds(items)
    didInitExpand.value = true
  }

  const loadFolders = async (ports: IBookshelfPorts) => {
    const store = getFolderStore(ports)
    if (!store) {
      folders.value = []
      return
    }
    const items = await store.list(await getOwnerId(ports))
    folders.value = items
    applyDefaultExpand(items)
  }

  const resolveImportFolderId = (folderId?: string) => {
    if (folderId !== undefined) {
      return folderId || undefined
    }
    const currentFolderId = resolvedFolderId.value
    return currentFolderId !== ALL_FOLDER_ID && currentFolderId !== UNCATEGORIZED_FOLDER_ID
      ? currentFolderId
      : undefined
  }

  const importOne = async (ports: IBookshelfPorts, handle: FileHandle,
    folderId?: string,
    options?: { fileName?: string; copyIntoApp?: boolean; opfs?: boolean; sourceUrl?: string },): Promise<Resource | undefined> => {
    const store = getResourceStore(ports)
    if (!store || !ports) {
      return undefined
    }
    const imported = await ports.fileImporter.importFile(handle, {
      fileName: options?.fileName,
      copyIntoApp: options?.copyIntoApp,
    })
    const fileName = imported.fileName || options?.fileName || (await getBookFileName(handle, chooseBookPorts(ports)))
    const { simpleId, size } = imported
    const opfs = options?.opfs === true || imported.opfs
    const resourceId = imported.resourceId?.trim()
    const persistedHandle = imported.handle
    const ownerId = await getOwnerId(ports)
    const now = Date.now()
    const existing = await store.getBySimpleId(ownerId, simpleId)
    const extension = getExtension(fileName, true) || ''
    const nextFolderId = resolveImportFolderId(folderId)
    if (existing?.id != null) {
      const previousPrivatePath =
        existing.opfs && typeof existing.handle === 'string' ? existing.handle : ''
      const updated = {
        ...existing,
        handle: persistedHandle,
        opfs,
        fileName,
        extension,
        size,
        updateDate: now,
        coverErrorCount: 0,
        aiExtractErrorCount: 0,
        ...(resourceId ? { resourceId } : {}),
        ...(options?.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
        ...(existing.coverStatus === 'failed' ? { coverStatus: 'pending' as const } : {}),
        ...(folderId !== undefined ? { folderId: nextFolderId } : {}),
      }
      await store.update(ownerId, updated)
      const removedPreviousPrivateCopy = Boolean(
        previousPrivatePath && previousPrivatePath !== persistedHandle,
      )
      if (removedPreviousPrivateCopy) {
        try {
          await ports.fileVisitor.deleteFile(previousPrivatePath)
        } catch {
          // Replacing the private copy must not fail the import.
        }
      }
      if (opfs || removedPreviousPrivateCopy) {
        notifyCacheBytesChanged(ports)
      }
      return updated
    }
    const added = await store.add(ownerId, {
      simpleId,
      ...(resourceId ? { resourceId } : {}),
      from: 'local',
      fileName,
      extension,
      size,
      handle: persistedHandle,
      opfs,
      ...(options?.sourceUrl ? { sourceUrl: options.sourceUrl } : {}),
      title: fileName,
      importDate: now,
      updateDate: now,
      coverStatus: 'pending',
      coverErrorCount: 0,
      folderId: nextFolderId,
    })
    if (opfs) {
      notifyCacheBytesChanged(ports)
    }
    return added
  }

  const cancelImport = () => {
    isImportCancelled.value = true
  }

  const beginImportShelfFilter = () => {
    importKeepsUserFilter = false
  }

  const adoptImportedShelfFilter = () => {
    if (importKeepsUserFilter || resources.value.length === 0 || shelfFilter.value === 'recent') {
      return
    }
    shelfFilter.value = 'recent'
    persistPrefs()
  }

  const closeImportPanel = () => {
    isImportPanelOpen.value = false
    importPanelFolderId.value = null
  }

  const importHandles = async (ports: IBookshelfPorts, handles: FileHandle[],
    folderId?: string,
    displayName?: string | readonly (string | { fileName: string; opfs?: boolean; sourceUrl?: string })[],) => {
    if (handles.length === 0) {
      return { savedCount: 0, cancelled: false }
    }
    beginImportShelfFilter()
    adoptImportedShelfFilter()
    closeImportPanel()
    isImportCancelled.value = false
    isImporting.value = true
    importProgress.value = { current: 0, total: handles.length, fileName: '' }
    let savedCount = 0
    let cancelled = false
    try {
      for (let index = 0; index < handles.length; index += 1) {
        if (isImportCancelled.value) {
          cancelled = true
          break
        }
        const handle = handles[index]
        const named = Array.isArray(displayName) ? displayName[index] : displayName
        const givenName = typeof named === 'string' ? named : named?.fileName
        const fileName = givenName?.trim() || (await getBookFileName(handle, chooseBookPorts(ports)))
        importProgress.value = { current: index, total: handles.length, fileName }
        const saved = await importOne(ports, handle, folderId, {
          fileName,
          ...(typeof named === 'object' && named?.opfs ? { opfs: true } : {}),
          ...(typeof named === 'object' && named?.sourceUrl ? { sourceUrl: named.sourceUrl } : {}),
        })
        if (saved) {
          savedCount += 1
          const item = markRaw(toBookshelfItem(saved))
          resources.value = upsertResourceInList(resources.value, item)
          enqueueCoverExtract(ports, [item])
        }
        importProgress.value = {
          current: index + 1,
          total: handles.length,
          fileName,
        }
      }
    } catch (error) {
      errorMessage.value = toErrorMessage(error)
    } finally {
      cancelled = cancelled || isImportCancelled.value
      isImporting.value = false
      isImportCancelled.value = false
      importProgress.value = null
    }
    return { savedCount, cancelled }
  }

  const saveImportedResource = async (ports: IBookshelfPorts, input: {
    simpleId: string
    folderId?: string
    from: ResourceSource
    customFileId: string
    handle: string
    fileName: string
    extension: string
    size: number
  }) => {
    const store = getResourceStore(ports)
    if (!store || !ports) {
      throw new Error('Could not save the book')
    }
    const ownerId = await getOwnerId(ports)
    const now = Date.now()
    const remoteId = input.customFileId.trim()
    const byRemote = remoteId
      ? (await store.list(ownerId)).find(
          (row) => row.from === input.from && (row.customFileId?.trim() ?? '') === remoteId,
        )
      : undefined
    const existing = byRemote?.id != null
      ? byRemote
      : await store.getBySimpleId(ownerId, input.simpleId)
    const nextFolderId = resolveImportFolderId(input.folderId)
    const importedFields = {
      from: input.from,
      customFileId: input.customFileId,
      handle: input.handle,
      fileName: input.fileName,
      extension: input.extension,
      size: input.size,
      updateDate: now,
    }
    let saved: Resource
    if (existing?.id != null) {
      saved = {
        ...existing,
        ...importedFields,
        coverErrorCount: 0,
        aiExtractErrorCount: 0,
        ...(existing.coverStatus === 'failed' ? { coverStatus: 'pending' as const } : {}),
        ...(input.folderId !== undefined ? { folderId: nextFolderId } : {}),
      }
      await store.update(ownerId, saved)
    } else {
      saved = await store.add(ownerId, {
        ...importedFields,
        simpleId: input.simpleId,
        title: input.fileName,
        importDate: now,
        coverStatus: 'pending' as const,
        coverErrorCount: 0,
        folderId: nextFolderId,
      })
    }
    const item = markRaw(toBookshelfItem(saved))
    resources.value = upsertResourceInList(resources.value, item)
    enqueueCoverExtract(ports, [item])
  }

  const replaceShelfSimpleId = (fromId: string, toId: string) => {
    resources.value = resources.value.map((item) =>
      item.simpleId === fromId ? markRaw({ ...item, simpleId: toId }) : item,
    )
    selectedIds.value = selectedIds.value.map((id) => (id === fromId ? toId : id))
    if (detailKey.value === fromId) {
      detailKey.value = toId
    }
  }

  const rememberCover = (simpleId: string, cover?: { cover?: string; customCover?: string }) => {
    const src = displayCoverSrc(cover)
    if (!simpleId) {
      return
    }
    if (src) {
      coverCache.set(simpleId, src)
    } else {
      coverCache.delete(simpleId)
    }
    bumpCoverEpoch()
  }

  const pointReaderAtSimpleId = (reader: Reader, simpleId: string) => {
    if (!reader.context) {
      return
    }
    reader.context.id = simpleId
    reader.context.openOptions.id = simpleId
  }

  const stampTabIdentity = (
    ports: IBookshelfPorts,
    tabId: string | undefined,
    saved: { id?: number; simpleId?: string },
  ) => {
    if (!tabId) {
      return
    }
    const workspace = ports.workspace
    const current = workspace?.tabs[tabId]
    if (!workspace || !current) {
      return
    }
    workspace.updateTab(tabId, {
      payload: {
        ...current.payload,
        ...(typeof saved.id === 'number' ? { bookshelfId: saved.id } : {}),
        ...(saved.simpleId ? { simpleId: saved.simpleId } : {}),
      },
    })
  }

  const settleOpenedProvisional = async (ports: IBookshelfPorts, reader: Reader, tabId?: string) => {
    const provisionalId = reader.context?.id?.trim() ?? ''
    if (!isProvisionalSimpleId(provisionalId) || !ports) {
      return
    }
    const store = getResourceStore(ports)
    if (!store) {
      return
    }
    coverQueue.cancel([provisionalId])
    const ownerId = await getOwnerId(ports)
    const current = await store.getBySimpleId(ownerId, provisionalId)
    if (current?.id == null || reader.context?.id !== provisionalId) {
      return
    }
    let sampled: { simpleId: string; size: number }
    try {
      sampled = await sampleShelfSimpleId(current, { fileUrlParser: ports.fileUrlParser, globalWorker: ports.globalWorker })
    } catch {
      return
    }
    const realId = sampled.simpleId.trim()
    if (!realId || !isProvisionalSimpleId(reader.context?.id) || reader.context.id !== provisionalId) {
      return
    }
    const host = ports
    const size = sampled.size > 0 ? sampled.size : current.size
    const existing = await store.getBySimpleId(ownerId, realId)
    if (existing?.id != null && existing.id !== current.id) {
      const updated = {
        ...existing,
        handle: current.handle,
        from: current.from,
        customFileId: current.customFileId,
        extension: current.extension || existing.extension,
        fileName: current.fileName || existing.fileName,
        size,
        updateDate: Date.now(),
      }
      resources.value = resources.value.map((item) =>
        item.simpleId === realId ? markRaw(toBookshelfItem(updated)) : item,
      )
      await store.update(ownerId, updated)
      const stored = existing.readingProgress
      let retarget = reader.context?.id === provisionalId
      if (retarget && stored?.location) {
        try {
          await reader.goto(stored.location)
        } catch {
          retarget = false
        }
      } else if (retarget && stored) {
        retarget = false
      }
      if (retarget && reader.context?.id === provisionalId) {
        pointReaderAtSimpleId(reader, realId)
        if (stored && reader.context) {
          reader.context.progress = stored
        }
      }
      const cover = await discardProvisionalBookData(host.storage, ownerId, provisionalId, realId)
      await store.delete(ownerId, current.id)
      dropShelfResource(current)
      rememberCover(realId, cover)
      coverCache.delete(provisionalId)
      stampTabIdentity(ports, tabId, { id: updated.id, simpleId: realId })
      enqueueCoverExtract(ports, [toBookshelfItem(updated)])
      return
    }
    replaceShelfSimpleId(provisionalId, realId)
    const promoted = {
      ...current,
      simpleId: realId,
      size,
      updateDate: Date.now(),
    }
    await store.update(ownerId, promoted)
    const cover = await adoptProvisionalBookData(host.storage, ownerId, provisionalId, realId)
    if (reader.context?.id === provisionalId) {
      pointReaderAtSimpleId(reader, realId)
    }
    rememberCover(realId, cover)
    coverCache.delete(provisionalId)
    stampTabIdentity(ports, tabId, { id: promoted.id, simpleId: realId })
    resources.value = resources.value.map((item) =>
      item.id === promoted.id ? markRaw(toBookshelfItem(promoted)) : item,
    )
    enqueueCoverExtract(ports, [toBookshelfItem(promoted)])
  }

  const runImportBatch = async <T>(ports: IBookshelfPorts, items: readonly T[],
    step: (item: T) => Promise<void>,
    fileName: (item: T) => string,
    failureOf: (error: unknown) => string,) => {
    const store = getResourceStore(ports)
    if (!store || !ports || isImporting.value || items.length === 0) {
      return { savedCount: 0, failed: 0, cancelled: false, failure: '' }
    }
    beginImportShelfFilter()
    adoptImportedShelfFilter()
    closeImportPanel()
    errorMessage.value = ''
    isImportCancelled.value = false
    isImporting.value = true
    importProgress.value = { current: 0, total: items.length, fileName: '' }
    let savedCount = 0
    let failed = 0
    let cancelled = false
    let failure = ''
    try {
      for (let index = 0; index < items.length; index += 1) {
        if (isImportCancelled.value) {
          cancelled = true
          break
        }
        const item = items[index]
        if (item == null) {
          continue
        }
        const name = fileName(item)
        importProgress.value = { current: index, total: items.length, fileName: name }
        try {
          await step(item)
          savedCount += 1
        } catch (error) {
          failed += 1
          failure = failureOf(error)
        }
        importProgress.value = {
          current: index + 1,
          total: items.length,
          fileName: name,
        }
      }
    } finally {
      cancelled = cancelled || isImportCancelled.value
      isImporting.value = false
      isImportCancelled.value = false
      importProgress.value = null
    }
    return { savedCount, failed, cancelled, failure }
  }

  const importFiles = async (ports: IBookshelfPorts, parentFolderId?: string) => {
    if (!ports || isImporting.value) {
      return
    }
    errorMessage.value = ''
    isImportCancelled.value = false
    const handles = await chooseBookFiles(true, undefined, chooseBookPorts(ports))
    if (handles.length === 0 || isImportCancelled.value) {
      return
    }
    await importHandles(ports, handles, parentFolderId)
  }

  const ensureImportedFolder = async (ports: IBookshelfPorts, name: string, parentId: string | null) => {
    const existing = folders.value.find(
      (folder) => folder.name === name && (folder.parentId ?? null) === parentId,
    )
    if (existing) {
      return existing
    }
    return createFolder(ports, name, parentId)
  }

  const importDirectoryHandles = async (ports: IBookshelfPorts, directories: DirectoryHandle[],
    parentFolderId?: string | null,) => {
    if (!ports || isImporting.value || directories.length === 0) {
      return { savedCount: 0, cancelled: false }
    }
    closeImportPanel()
    const host = ports
    errorMessage.value = ''
    isImportCancelled.value = false
    let cancelled = false
    let savedCount = 0
    beginImportShelfFilter()
    isImporting.value = true
    try {
      const visitor = host.fileVisitor
      const extensions = formatCatalogExtensions()
      let total = 0
      for (const directory of directories) {
        if (isImportCancelled.value) {
          cancelled = true
          break
        }
        total += await visitor.getFileCount(directory, true, extensions)
      }
      importProgress.value = { current: 0, total, fileName: '' }
      if (!cancelled && total > 0) {
        adoptImportedShelfFilter()
        const rootParentId = parentFolderId ?? null
        for (const directory of directories) {
          if (isImportCancelled.value) {
            cancelled = true
            break
          }
          await walkImportFolderTree(directory, rootParentId, extensions, {
            checkContainFiles: (dir, exts) => visitor.checkContainFiles(dir, exts),
            getDirectoryName: (dir) => visitor.getDirectoryName(dir),
            getFiles: (dir, exts) => visitor.getFiles(dir, exts),
            getDirectories: (dir) => visitor.getDirectories(dir),
            ensureFolder: async (name, parentId) => {
              const folder = await ensureImportedFolder(ports, name, parentId)
              return folder?.id
            },
            importFile: async (handle, folderId) => {
              const fileName = await getBookFileName(handle, chooseBookPorts(ports))
              const current = importProgress.value?.current ?? 0
              importProgress.value = { current, total, fileName }
              const saved = await importOne(ports, handle, folderId)
              if (saved) {
                savedCount += 1
                const item = markRaw(toBookshelfItem(saved))
                resources.value = upsertResourceInList(resources.value, item)
                enqueueCoverExtract(ports, [item])
              }
              importProgress.value = { current: current + 1, total, fileName }
            },
            isCancelled: () => isImportCancelled.value,
          })
        }
      }
    } catch (error) {
      errorMessage.value = toErrorMessage(error)
    } finally {
      cancelled = cancelled || isImportCancelled.value
      isImporting.value = false
      isImportCancelled.value = false
      importProgress.value = null
    }
    return { savedCount, cancelled }
  }

  const importFolders = async (ports: IBookshelfPorts, parentFolderId?: string | null) => {
    if (!ports || isImporting.value) {
      return
    }
    const host = ports
    if (host.supportChooseDirectories?.() !== true) {
      return
    }
    errorMessage.value = ''
    isImportCancelled.value = false
    const directories = await chooseBookDirectories(chooseBookPorts(ports))
    if (directories.length === 0 || isImportCancelled.value) {
      return
    }
    await importDirectoryHandles(ports, directories, parentFolderId)
  }

  const openImportPanel = (folderId?: string) => {
    importPanelFolderId.value = folderId?.trim() ? folderId : null
    isImportPanelOpen.value = true
  }

  const openHandleAsTab = async (ports: IBookshelfPorts, handle: FileHandle, fileName?: string) => {
    const workspace = ports.workspace
    if (!workspace) {
      return
    }
    if (typeof File !== 'undefined' && handle instanceof File) {
      if (!handle.size) {
        errorMessage.value = 'Unable to access the file'
        return
      }
      await openWorkspaceSource(handle, workspace, handle.name, {
        fileName: handle.name,
        extension: getExtension(handle.name, true) || '',
      }, ports.fileVisitor)
      return
    }
    const name = fileName || (await getBookFileName(handle, chooseBookPorts(ports)))
    await openWorkspaceSource(handle, workspace, name, {
      fileName: name,
      extension: getExtension(name, true) || '',
    }, ports.fileVisitor)
  }

  const openFile = async (ports: IBookshelfPorts) => {
    errorMessage.value = ''
    const handles = await chooseBookFiles(false, undefined, chooseBookPorts(ports))
    const handle = handles[0]
    if (!handle) {
      return
    }
    try {
      await openHandleAsTab(ports, handle)
    } catch (error) {
      errorMessage.value = toErrorMessage(error)
    }
  }

  const openExternalFile = async (ports: IBookshelfPorts, handle: FileHandle,
    options?: { fileName?: string; offerShelf?: boolean },) => {
    if (!ports || !handle) {
      return
    }
    errorMessage.value = ''
    try {
      await openHandleAsTab(ports, handle, options?.fileName)
      if (options?.offerShelf) {
        pendingExternalOpen = { handle, fileName: options.fileName }
      }
    } catch (error) {
      errorMessage.value = toErrorMessage(error)
    }
  }

  const stampOpenedBookTab = (
    ports: IBookshelfPorts,
    tabId: string | undefined,
    saved: { id: number; simpleId?: string },
  ) => {
    if (!tabId) {
      return
    }
    const workspace = ports.workspace
    const current = workspace?.tabs[tabId]
    if (!workspace || !current) {
      return
    }
    workspace.updateTab(tabId, {
      payload: {
        ...current.payload,
        bookshelfId: saved.id,
        ...(saved.simpleId ? { simpleId: saved.simpleId } : {}),
      },
    })
  }

  const consumeExternalOpenOffer = async (ports: IBookshelfPorts) => {
    const pending = pendingExternalOpen
    pendingExternalOpen = null
    if (!pending || !ports || externalShelfOffer.value || isAddingExternalToShelf.value) {
      return
    }
    try {
      const identified = await ports.fileImporter.identifyFile(pending.handle, {
        fileName: pending.fileName,
      })
      const simpleId = identified.simpleId.trim()
      if (!simpleId) {
        return
      }
      const ownerId = await getOwnerId(ports)
      const recorded = await ports.storage.externalOpenOffer.get(ownerId, simpleId)
      if (recorded) {
        return
      }
      const onShelf = await getResourceStore(ports)?.getBySimpleId(ownerId, simpleId)
      if (onShelf) {
        return
      }
      externalShelfOffer.value = {
        handle: pending.handle,
        fileName: identified.fileName || pending.fileName || '',
        simpleId,
      }
    } catch {
      // Leave the offer unrecorded. The next external open can ask again.
    }
  }

  const requestAddOpenedBookToShelf = async (ports: IBookshelfPorts, tabId: string) => {
    if (!tabId || !ports || externalShelfOffer.value || isAddingExternalToShelf.value) {
      return
    }
    const tab = ports.workspace?.tabs[tabId]
    const source = tab?.url
    if (!tab || !isShelfAddableSource(source) || typeof tab.payload?.bookshelfId === 'number') {
      return
    }
    errorMessage.value = ''
    try {
      const identified = await ports.fileImporter.identifyFile(source, {
        fileName: tab.payload?.fileName || tab.title,
      })
      const simpleId = identified.simpleId.trim()
      if (!simpleId) {
        return
      }
      const ownerId = await getOwnerId(ports)
      const onShelf = await getResourceStore(ports)?.getBySimpleId(ownerId, simpleId)
      if (onShelf) {
        if (typeof onShelf.id === 'number') {
          stampOpenedBookTab(ports, tabId, { id: onShelf.id, simpleId: onShelf.simpleId })
        }
        return
      }
      externalShelfOffer.value = {
        handle: source,
        fileName: identified.fileName || tab.payload?.fileName || tab.title || '',
        simpleId,
        tabId,
      }
    } catch (error) {
      errorMessage.value = toErrorMessage(error)
    }
  }

  const declineExternalShelfOffer = async (ports: IBookshelfPorts) => {
    const offer = externalShelfOffer.value
    if (!offer || isAddingExternalToShelf.value || !ports) {
      return
    }
    try {
      await ports.storage.externalOpenOffer.save({
        ownerId: await getOwnerId(ports),
        simpleId: offer.simpleId,
        addedToShelf: false,
        updatedAt: Date.now(),
      })
      externalShelfOffer.value = null
    } catch (error) {
      errorMessage.value = toErrorMessage(error)
    }
  }

  const acceptExternalShelfOffer = async (ports: IBookshelfPorts) => {
    const offer = externalShelfOffer.value
    if (!offer || isAddingExternalToShelf.value) {
      return
    }
    isAddingExternalToShelf.value = true
    errorMessage.value = ''
    try {
      const saved = await importOne(ports, offer.handle, undefined, {
        fileName: offer.fileName,
        copyIntoApp: true,
      })
      if (!saved?.simpleId) {
        throw new Error('Unable to add the book')
      }
      const item = markRaw(toBookshelfItem(saved))
      resources.value = upsertResourceInList(resources.value, item)
      enqueueCoverExtract(ports, [item])
      if (typeof saved.id === 'number') {
        stampOpenedBookTab(ports, offer.tabId, { id: saved.id, simpleId: saved.simpleId })
      }
      externalShelfOffer.value = null
      await ports
        .storage.externalOpenOffer.save({
          ownerId: await getOwnerId(ports),
          simpleId: saved.simpleId,
          addedToShelf: true,
          updatedAt: Date.now(),
        })
        .catch(() => undefined)
    } catch (error) {
      errorMessage.value = toErrorMessage(error)
    } finally {
      isAddingExternalToShelf.value = false
    }
  }

  const persistResource = async (ports: IBookshelfPorts, next: BookshelfItem | Resource) => {
    const store = getResourceStore(ports)
    if (!store || next.id == null) {
      return
    }
    await store.update(await getOwnerId(ports), next as Resource)
    commitListItem(next)
  }

  const touchLastReadDate = async (ports: IBookshelfPorts, resource: BookshelfItem) => {
    const next: BookshelfItem = { ...resource, lastReadDate: Date.now() }
    if (next.manualReadStatus === 'unread') {
      next.manualReadStatus = undefined
    }
    await persistResource(ports, next)
    if (next.id != null) {
      await rememberReading(ports, next)
    }
  }

  /**
   * Open a shelf book. A missing link cache is downloaded again, then the tab opens and last-read time updates.
   * quiet only skips the shelf error UI: it does not clear errorMessage, and a missing entry does not set it to 'record'.
   * Download, open, and last-read still run. Callers that already report failure (cold start, AI citation) pass quiet.
   */
  const openResource = async (ports: IBookshelfPorts, resource: BookshelfItem, options?: { quiet?: boolean }) => {
    const quiet = options?.quiet === true
    if (!quiet) {
      errorMessage.value = ''
    }
    const workspace = ports.workspace
    if (!workspace) {
      return false
    }
    if (workspace.hasOpenedWorkspace) {
      workspace.showWorkspace()
    }
    const full = await loadFullResource(ports, resource)
    if (!full) {
      if (!quiet) {
        errorMessage.value = 'record'
      }
      return false
    }
    closeResourceDetail()
    const restored = await restoreDownloadedUrlBook(full, urlBookPorts(ports))
    if (restored.handle !== full.handle && restored.id != null) {
      await persistResource(ports, restored)
    }
    const result = await openBookshelfResource(restored, workspace)
    if (result.ok) {
      await touchLastReadDate(ports, toBookshelfItem(restored))
      return true
    }
    return false
  }

  const updateResourceFields = async (ports: IBookshelfPorts, resource: BookshelfItem,
    fields: { title?: string; author?: string },) => {
    await persistResource(ports, {
      ...resource,
      title: fields.title ?? resource.title,
      author: fields.author ?? resource.author,
      updateDate: Date.now(),
    })
  }

  const updateResourceDetailFields = async (ports: IBookshelfPorts, resource: BookshelfItem,
    fields: {
      abstract?: string
      additionalInfo?: string
      authorInfo?: string
      backgroundInfo?: string
      recommendedBooks?: RecommendedBook[]
    },) => {
    const store = getResourceStore(ports)
    if (!store || resource.id == null) {
      return
    }
    await store.update(await getOwnerId(ports), {
      ...resource,
      ...fields,
      updateDate: Date.now(),
    } as Resource)
    commitListItem({
      ...resource,
      abstract: fields.abstract ?? resource.abstract,
      updateDate: Date.now(),
    })
  }

  const setResourceManualReadStatus = async (ports: IBookshelfPorts, resource: BookshelfItem,
    status: ManualReadStatus,) => {
    const next: BookshelfItem = {
      ...resource,
      manualReadStatus: status,
      updateDate: Date.now(),
    }
    await persistResource(ports, next)
    if (next.id != null) {
      await rememberReading(ports, next)
    }
  }

  const withAllowSync = async (ports: IBookshelfPorts, items: BookshelfItem[]) => {
    if (!ports || items.length === 0) {
      return items
    }
    const kv = ports.storage?.kv
    if (!kv) {
      return items
    }
    const flags = await indexAllowSync(kv)
    return items.map((item) => {
      const allowSync = lookupAllowSync(flags, item.simpleId)
      if (allowSync !== true && allowSync !== false) {
        return item
      }
      return { ...item, allowSync }
    })
  }

  const stampAllowSync = (resource: BookshelfItem, allowSync: boolean) => {
    resources.value = resources.value.map((item) =>
      matchesShelfItem(item, resource) ? markRaw({ ...item, allowSync }) : item,
    )
  }

  const withoutAllowSync = <T extends { allowSync?: boolean }>(resource: T) => {
    const { allowSync: _allowSync, ...rest } = resource
    return rest
  }

  const saveAllowSync = async (ports: IBookshelfPorts, resource: BookshelfItem | Resource, allowSync: boolean) => {
    if (!ports) {
      return
    }
    const kv = ports.storage?.kv
    if (!kv) {
      return
    }
    await patchResourceSettings(
      kv,
      { simpleId: resource.simpleId },
      'sync',
      { allowSync },
    )
  }

  const setResourceAllowSync = async (ports: IBookshelfPorts, resource: BookshelfItem,
    allowSync: boolean,): Promise<SetAllowSyncResult> => {
    const full = (await loadFullResource(ports, resource)) ?? resource
    if (allowSync) {
      await saveAllowSync(ports, full, true)
      await persistResource(ports, {
        ...withoutAllowSync(full),
        updateDate: Date.now(),
      })
      stampAllowSync(resource, true)
      return { ok: true, freedBytes: 0 }
    }
    await persistOptOut(ports, full)
    return {
      ok: true,
      freedBytes: syncedFileSize(full),
    }
  }

  /** `filePath` stays until the next push removes the remote file. */
  const markUnsynced = (ports: IBookshelfPorts, full: BookshelfItem | Resource) =>
    persistResource(ports, {
      ...withoutAllowSync(full),
      fileSynced: false,
      updateDate: Date.now(),
    })

  const persistOptOut = async (ports: IBookshelfPorts, full: BookshelfItem | Resource) => {
    await saveAllowSync(ports, full, false)
    await markUnsynced(ports, full)
    stampAllowSync(full, false)
  }

  const revokeBooksOutsideSelectedScope = async (ports: IBookshelfPorts) => {
    const store = getResourceStore(ports)
    if (!store || !ports) {
      return
    }
    const ownerId = await getOwnerId(ports)
    const rows = await store.list(ownerId)
    const kv = ports.storage?.kv
    const flags = kv ? await indexAllowSync(kv) : new Map<string, boolean>()
    const leaving = rows.filter(
      (item) => hasSyncedFile(item) && !isBookInSyncSet(lookupAllowSync(flags, item.simpleId), 'selected'),
    )
    for (const full of leaving) {
      await markUnsynced(ports, full)
    }
  }

  const selectedTargets = () => {
    const selected = new Set(selectedIds.value)
    return resources.value.filter(
      (item) => selected.has(resourceKey(item)) && item.id != null,
    )
  }

  const markSelectedReadStatus = async (ports: IBookshelfPorts, status: ManualReadStatus) => {
    const targets = selectedTargets()
    for (const resource of targets) {
      await setResourceManualReadStatus(ports, resource, status)
    }
    setEditing(false)
    return targets.length
  }

  const markSelectedAllowSync = async (ports: IBookshelfPorts, allowSync: boolean): Promise<MarkAllowSyncResult> => {
    const targets = selectedTargets()
    if (allowSync) {
      let count = 0
      for (const resource of targets) {
        const result = await setResourceAllowSync(ports, resource, true)
        if (result.ok) {
          count += 1
        }
      }
      if (count > 0) {
        setEditing(false)
      }
      return { count, freedBytes: 0, failed: targets.length - count }
    }
    const fulls: Array<BookshelfItem | Resource> = []
    for (const resource of targets) {
      fulls.push((await loadFullResource(ports, resource)) ?? resource)
    }
    let freedBytes = 0
    for (const full of fulls) {
      freedBytes += syncedFileSize(full)
      await persistOptOut(ports, full)
    }
    if (fulls.length > 0) {
      setEditing(false)
    }
    return { count: fulls.length, freedBytes, failed: 0 }
  }

  const setCustomCover = async (ports: IBookshelfPorts, resource: BookshelfItem, file: File) => {
    const store = getCoverStore(ports)
    const simpleId = resource.simpleId
    if (!store || !simpleId || !ports) {
      return false
    }
    const extension = (getExtension(file.name, true) || '').toLowerCase()
    if (!ALLOWED_COVER_EXTENSIONS.has(extension)) {
      return false
    }
    const host = ports
    let dataUrl: string
    try {
      const resized = await host.globalWorker.resizeImage(file, COVER_IMAGE_SIZE, COVER_IMAGE_SIZE, {
        quality: 0.9,
        mimetype: 'image/jpeg',
        meetMinSide: true,
      })
      dataUrl = resized?.size ? await blobToDataUrl(resized) : await blobToDataUrl(file)
    } catch {
      dataUrl = await blobToDataUrl(file)
    }
    if (!dataUrl) {
      return false
    }
    const ownerId = await getOwnerId(ports)
    const existing = await store.get(ownerId, simpleId)
    const next: ResourceCover = {
      simpleId,
      cover: existing?.cover,
      customCover: dataUrl,
    }
    await store.put(ownerId, next)
    coverCache.set(simpleId, displayCoverSrc(next))
    bumpCoverEpoch()
    return true
  }

  const removeLocalOnlyBookData = async (ports: IBookshelfPorts, resource: Pick<Resource, 'simpleId' | 'extension' | 'handle' | 'opfs'>,) => {
    if (!ports) {
      return
    }
    const { fileVisitor, storage } = ports
    const ownerId = await getOwnerId(ports)
    const removed = new Set<string>()
    const deleteLocalFile = async (path?: string) => {
      if (!path || path.startsWith('content://') || removed.has(path)) {
        return
      }
      removed.add(path)
      try {
        await fileVisitor.deleteFile(path)
      } catch {
        // Cache cleanup must not block removing the book.
      }
    }
    if (resource.opfs && typeof resource.handle === 'string') {
      await deleteLocalFile(resource.handle)
    }
    await deleteLocalFile(
      await composeRemoteCachePath(fileVisitor, {
        simpleId: resource.simpleId,
        extension: resource.extension,
      }),
    )
    if (!resource.simpleId) {
      return
    }
    try {
      await storage.imageSize?.deleteBySimpleId(ownerId, resource.simpleId)
    } catch {
      // Local image-size rows are optional.
    }
    try {
      await storage.cover?.delete(ownerId, resource.simpleId)
    } catch {
      // Cover cleanup must not block removing the book.
    }
    coverCache.delete(resource.simpleId)
    bumpCoverEpoch()
    const spineTextsFileStore = new SpineTextsFileStore(fileVisitor, async (simpleId) => {
      const row = await storage.resource.getBySimpleId(ownerId, simpleId)
      return row != null
    })
    await spineTextsFileStore.delete(resource.simpleId)
  }

  const purgeRelatedBookData = async (ports: IBookshelfPorts, resource: { simpleId?: string }) => {
    if (!ports) {
      return
    }
    const { storage, fileVisitor } = ports
    try {
      await purgeBookData(resource, {
        ownerId: await getOwnerId(ports),
        storage,
        deleteCollectedImage: (filePath) => ports.collectedImage.delete(filePath),
        deleteFile: (path) => fileVisitor.deleteFile(path),
      })
    } catch {
      // Related-data cleanup must not block removing the book.
    }
  }

  const dropShelfResource = (resource: Pick<BookshelfItem, 'simpleId'>) => {
    const existing = resources.value.find((item) => matchesShelfItem(item, resource))
    if (existing?.simpleId) {
      coverQueue.cancel([existing.simpleId])
    } else if (resource.simpleId) {
      coverQueue.cancel([resource.simpleId])
    }
    resources.value = resources.value.filter((item) => !matchesShelfItem(item, resource))
    if (!existing) {
      return
    }
    const key = resourceKey(existing)
    selectedIds.value = selectedIds.value.filter((id) => id !== key)
    if (detailKey.value === key) {
      detailKey.value = ''
    }
  }

  const applyResourceTableChange = async (ports: IBookshelfPorts, action: TableDataChangeAction,
    payload: TableDataChangePayload, from?: StorageOrigin,) => {
    if (action === 'delete') {
      const resource = asChangedResource(payload.resource)
      if (!resource) {
        return
      }
      await removeLocalOnlyBookData(ports, resource)
      await purgeRelatedBookData(ports, resource)
      dropShelfResource(resource)
      notifyCacheBytesChanged(ports)
      return
    }
    const resource = asChangedResource(payload.content)
    if (!resource) {
      return
    }
    if (hasResource(resource)) {
      patchShelfSyncFields(resource)
      patchShelfReadingFields(resource)
      if (from === 'server') {
        await patchShelfExtractFields(ports, resource)
      }
      return
    }
    commitListItem(resource)
    enqueueCoverExtract(ports, [toBookshelfItem(resource)])
  }

  const patchShelfSyncFields = (incoming: Resource) => {
    const index = resources.value.findIndex((item) => matchesShelfItem(item, incoming))
    if (index < 0) {
      return
    }
    const hasFilePath = Object.prototype.hasOwnProperty.call(incoming, 'filePath')
    const hasCustomFileId = Object.prototype.hasOwnProperty.call(incoming, 'customFileId')
    const hasFileSynced = Object.prototype.hasOwnProperty.call(incoming, 'fileSynced')
    if (!hasFilePath && !hasCustomFileId && !hasFileSynced) {
      return
    }
    const current = resources.value[index]
    const filePath = hasFilePath
      ? incoming.filePath?.trim() || undefined
      : current.filePath
    const customFileId = hasCustomFileId
      ? incoming.customFileId?.trim() || undefined
      : current.customFileId
    const fileSynced = hasFileSynced ? incoming.fileSynced === true : current.fileSynced
    if (
      (current.filePath?.trim() || undefined) === filePath &&
      (current.customFileId?.trim() || undefined) === customFileId &&
      (current.fileSynced === true) === (fileSynced === true)
    ) {
      return
    }
    const next = resources.value.slice()
    next[index] = markRaw({
      ...current,
      filePath,
      customFileId,
      fileSynced,
    })
    resources.value = next
  }

  /** Shows reading progress saved after the shelf loaded, such as the last write of a closing reader. */
  const patchShelfReadingFields = (incoming: Resource) => {
    const index = resources.value.findIndex((item) => matchesShelfItem(item, incoming))
    const current = resources.value[index]
    if (!current || incoming.lastReadDate == null) {
      return
    }
    if (current.lastReadDate != null && incoming.lastReadDate <= current.lastReadDate) {
      return
    }
    const { progress, lastReadDate, duration } = toBookshelfItem(incoming)
    const next = resources.value.slice()
    next[index] = markRaw({
      ...current,
      progress: progress ?? current.progress,
      lastReadDate,
      duration: duration ?? current.duration,
    })
    resources.value = next
  }

  /** Shows the cover and metadata that another device extracted after this book arrived. */
  const patchShelfExtractFields = async (ports: IBookshelfPorts, incoming: Resource) => {
    const index = resources.value.findIndex((item) => matchesShelfItem(item, incoming))
    const current = resources.value[index]
    if (!current || !needsResourceExtract(current)) {
      return
    }
    const { title, author, publisher, issueDate, coverStatus, coverErrorCount } = toBookshelfItem(incoming)
    const patched = markRaw({ ...current, title, author, publisher, issueDate, coverStatus, coverErrorCount })
    const next = resources.value.slice()
    next[index] = patched
    resources.value = next
    if (patched.simpleId && coverCache.has(patched.simpleId)) {
      await ensureCoverLoaded(ports, patched)
    }
  }

  const onResourceTableChange = (
    tableName: string,
    action: TableDataChangeAction,
    payload: TableDataChangePayload,
    from?: StorageOrigin,
  ) => {
    const ports = shelfEventPorts
    if (!ports) {
      return
    }
    const name = tableName.toLowerCase()
    if (name === TableNames.ResourceSettingsTableName) {
      applySettingsAllowSync(payload)
      return
    }
    if (name !== TableNames.ResourceTableName) {
      return
    }
    void applyResourceTableChange(ports, action, payload, from)
  }

  const applySettingsAllowSync = (payload: TableDataChangePayload) => {
    const content = payload.content
    if (!content || typeof content !== 'object') {
      return
    }
    const settings = content as { simpleId?: string; sync?: { allowSync?: boolean } }
    if (settings.sync?.allowSync !== true && settings.sync?.allowSync !== false) {
      return
    }
    const match = resources.value.find((item) => matchesShelfItem(item, settings))
    if (match) {
      stampAllowSync(match, settings.sync.allowSync)
    }
  }

  const clearShelfForReload = () => {
    resources.value = []
    folders.value = []
    selectedIds.value = []
    hasLoaded.value = false
    setEditing(false)
    closeResourceDetail()
  }

  const startCloudSync = async (ports: IBookshelfPorts) => {
    if (!ports) {
      return
    }
    await ports.cloudSynchronizer?.startIfEnabled()
  }

  let loginReload: Promise<void> | undefined

  const reloadAfterLogin = async (ports: IBookshelfPorts) => {
    if (resourcesLoad) {
      await resourcesLoad
    }
    clearShelfForReload()
    await loadResources(ports)
    await startCloudSync(ports)
  }

  const onLoginSuccessfully = () => {
    const ports = shelfEventPorts
    if (!ports) {
      return
    }
    const run = reloadAfterLogin(ports).finally(() => {
      if (loginReload === run) {
        loginReload = undefined
      }
    })
    loginReload = run
  }

  const finishInitialShelf = async (ports: IBookshelfPorts) => {
    if (loginReload) {
      await loginReload
      return
    }
    await startCloudSync(ports)
  }

  let didBindShelfEvents = false
  const bindShelfEvents = (ports: IBookshelfPorts) => {
    shelfEventPorts = ports
    bindUserSession(ports)
    if (didBindShelfEvents || !ports) {
      return
    }
    const events = ports.events
    if (!events?.on) {
      return
    }
    events.on(EventNames.TableDataChange, onResourceTableChange)
    events.on(UserEventNames.LoginSuccessfully, onLoginSuccessfully)
    didBindShelfEvents = true
  }

  const deleteResource = async (ports: IBookshelfPorts, resource: BookshelfItem) => {
    const store = getResourceStore(ports)
    if (!store || resource.id == null) {
      return
    }
    const ownerId = await getOwnerId(ports)
    const full = await loadFullResource(ports, resource)
    await removeLocalOnlyBookData(ports, {
      simpleId: full?.simpleId || resource.simpleId,
      extension: full?.extension || resource.extension,
      handle: full?.handle,
      opfs: full?.opfs,
    })
    await store.delete(ownerId, resource.id)
    await purgeRelatedBookData(ports, {
      simpleId: full?.simpleId || resource.simpleId,
    })
    await forgetReading(ports, full?.simpleId || resource.simpleId)
    dropShelfResource(resource)
    notifyCacheBytesChanged(ports)
  }

  const ensureCoverLoaded = async (ports: IBookshelfPorts, resource: BookshelfItem) => {
    const simpleId = resource.simpleId
    if (!simpleId) {
      return
    }
    if (coverCache.get(simpleId)) {
      coverCache.touch(simpleId)
      return
    }
    const store = getCoverStore(ports)
    if (!store) {
      return
    }
    const ownerId = await getOwnerId(ports)
    const row = await store.get(ownerId, simpleId)
    const src = displayCoverSrc(row)
    if (src) {
      coverCache.set(simpleId, src)
      bumpCoverEpoch()
      return
    }
    if (!row || resource.coverStatus !== 'done' || resource.id == null) {
      return
    }
    const resourceStore = getResourceStore(ports)
    if (!resourceStore) {
      return
    }
    const full = await resourceStore.get(ownerId, resource.id)
    if (!full) {
      return
    }
    await store.delete(ownerId, simpleId)
    const next = { ...full, coverStatus: 'pending' as const }
    await resourceStore.update(ownerId, next)
    commitListItem(next)
    coverQueue.prioritize(markRaw(toBookshelfItem(next)))
  }

  const prepareCover = (ports: IBookshelfPorts, resource: BookshelfItem) => {
    coverExtractPorts = ports
    bindUserSession(ports)
    if (resource.simpleId) {
      coverCache.reserve(resource.simpleId)
      void ensureCoverLoaded(ports, resource)
    }
    if (needsResourceExtract(resource)) {
      coverQueue.prioritize(resource)
    }
  }

  const detailResource = computed(
    () => resources.value.find((item) => resourceKey(item) === detailKey.value) ?? null,
  )

  const pinDetailCover = (ports: IBookshelfPorts, resource: BookshelfItem | null) => {
    coverCache.unpin()
    const simpleId = resource?.simpleId
    if (!simpleId) {
      return
    }
    coverCache.pin(simpleId)
    prepareCover(ports, resource)
  }

  const stoppedAiMetadataKeys = new Set<string>()
  let aiMetadataAbort: AbortController | null = null

  const isAiMetadataRunning = (phase?: AiMetadataJobPhase | null) =>
    phase === 'reading' || phase === 'enriching' || phase === 'saving'

  const resolveAiExtractId = (resource: Pick<Resource, 'simpleId'>) =>
    resource.simpleId?.trim() || ''

  const ownsAiMetadataAbort = (abort: AbortController) => aiMetadataAbort === abort

  const cancelAiMetadataExtract = async (markStopped: boolean) => {
    const key = aiMetadataJob.value?.key
    if (markStopped && key) {
      stoppedAiMetadataKeys.add(key)
    }
    aiMetadataAbort?.abort()
    aiMetadataAbort = null
    if (aiMetadataJob.value && isAiMetadataRunning(aiMetadataJob.value.phase)) {
      aiMetadataJob.value = null
    }
  }

  const persistAiMetadata = async (ports: IBookshelfPorts, resource: Resource, patch: Partial<Resource>) => {
    const store = getResourceStore(ports)
    if (!store || resource.id == null) {
      return
    }
    const next = { ...resource, ...patch, updateDate: Date.now() }
    await store.update(await getOwnerId(ports), next)
    commitListItem(next)
  }

  const maybeStartAiMetadataExtract = async (ports: IBookshelfPorts, deps: ExtractAiMetadataDeps,
    resource: Resource,
    options?: { ignoreErrorLimit?: boolean; force?: boolean },) => {
    const key = resourceKey(resource)
    const force = options?.force === true
    if (!force && autoEnrichBookDetails.value && hasSyncedFile(resource)) {
      // Only a manual request downloads a synced book for its synopsis.
      if ((await isRemoteOnlyBook(resource, ports.fileVisitor)) || detailKey.value !== key) {
        return
      }
    }
    const ignoreErrorLimit = force || options?.ignoreErrorLimit === true
    if (ignoreErrorLimit) {
      stoppedAiMetadataKeys.delete(key)
    }
    if (aiMetadataJob.value?.key === key && isAiMetadataRunning(aiMetadataJob.value.phase)) {
      return
    }
    if (!force && ports.isBookBusy?.(key)) {
      return
    }
    if (aiMetadataJob.value && aiMetadataJob.value.key !== key) {
      await cancelAiMetadataExtract(false)
      if (aiMetadataJob.value?.key !== key) {
        aiMetadataJob.value = null
      }
    }
    if (aiMetadataJob.value?.key === key && isAiMetadataRunning(aiMetadataJob.value.phase)) {
      return
    }
    const errorCount = resource.aiExtractErrorCount ?? 0
    const useful = hasUsefulAiMetadata(resource.aiMetadata)
    const stopped = !ignoreErrorLimit && stoppedAiMetadataKeys.has(key)
    if (
      !force &&
      !shouldAutoEnrichAiMetadata({
        autoEnrich: autoEnrichBookDetails.value,
        hasUsefulAiMetadata: useful,
        stopped,
        errorCount,
        hasModel: true,
        ignoreErrorLimit: true,
      })
    ) {
      return
    }

    const reportError = force
    const abort = new AbortController()
    aiMetadataAbort?.abort()
    aiMetadataAbort = abort
    aiMetadataJob.value = { key, phase: 'reading', percent: 4, reportError }

    const availability = await resolveUsableAiModel({
      account: deps.account,
      modelProvider: deps.modelProvider,
    })
    if (!ownsAiMetadataAbort(abort)) {
      return
    }
    if (availability.ok === false) {
      aiMetadataJob.value = {
        key,
        phase: 'needsModel',
        percent: 0,
        errorKind: availability.reason,
        reportError,
      }
      return
    }
    if (!ignoreErrorLimit && isAiMetadataErrorLimitReached(errorCount)) {
      aiMetadataJob.value = { key, phase: 'failed', percent: 0, errorKind: 'failed', reportError }
      return
    }

    const extractId = resolveAiExtractId(resource)
    if (!extractId) {
      aiMetadataJob.value = { key, phase: 'failed', percent: 0, errorKind: 'empty', reportError }
      return
    }
    const result = await extractAiMetadata(deps, {
      simpleId: extractId,
      signal: abort.signal,
      onProgress: (progress) => {
        if (!ownsAiMetadataAbort(abort) || abort.signal.aborted) {
          return
        }
        aiMetadataJob.value = { key, phase: progress.phase, percent: progress.percent, reportError }
      },
    })
    if (!ownsAiMetadataAbort(abort)) {
      return
    }
    if (abort.signal.aborted || result.reason === 'cancelled') {
      if (aiMetadataJob.value?.key === key) {
        aiMetadataJob.value = null
      }
      return
    }
    if (result.reason === 'no-model' || result.reason === 'need-login' || result.reason === 'no-token') {
      aiMetadataJob.value = {
        key,
        phase: 'needsModel',
        percent: 0,
        errorKind: result.reason,
        errorMessage: result.message,
        reportError,
      }
      return
    }
    const latest = await loadFullResource(ports, resource)
    if (!ownsAiMetadataAbort(abort) || abort.signal.aborted) {
      if (ownsAiMetadataAbort(abort) && aiMetadataJob.value?.key === key) {
        aiMetadataJob.value = null
      }
      return
    }
    if (!latest) {
      if (aiMetadataJob.value?.key === key) {
        aiMetadataJob.value = null
      }
      return
    }
    if (result.ok && result.metadata) {
      await persistAiMetadata(ports, latest, { aiMetadata: result.metadata, aiExtractErrorCount: 0 })
      if (ownsAiMetadataAbort(abort) && aiMetadataJob.value?.key === key) {
        aiMetadataJob.value = null
      }
      return
    }
    await persistAiMetadata(ports, latest, { aiExtractErrorCount: (latest.aiExtractErrorCount ?? 0) + 1 })
    if (!ownsAiMetadataAbort(abort) || aiMetadataJob.value?.key !== key) {
      return
    }
    const errorKind: AiMetadataFailKind = result.reason ?? 'failed'
    aiMetadataJob.value = {
      key,
      phase: 'failed',
      percent: 0,
      errorKind,
      errorMessage: result.message,
      reportError,
    }
  }

  const stopAiMetadataExtract = () => {
    void cancelAiMetadataExtract(true)
  }

  const retryAiMetadataExtract = async (ports: IBookshelfPorts, deps: ExtractAiMetadataDeps, resource: Resource) => {
    await maybeStartAiMetadataExtract(ports, deps, resource, { force: true })
  }

  const openAutoEnrichSettings = () => {
    isAutoEnrichSettingsOpen.value = true
  }

  const closeAutoEnrichSettings = () => {
    isAutoEnrichSettingsOpen.value = false
  }

  const setAutoEnrichBookDetails = (ports: IBookshelfPorts, deps: ExtractAiMetadataDeps, value: boolean) => {
    autoEnrichBookDetails.value = value
    persistPrefs()
    if (!value) {
      void cancelAiMetadataExtract(false)
      if (aiMetadataJob.value?.phase === 'needsModel' || aiMetadataJob.value?.phase === 'failed') {
        aiMetadataJob.value = null
      }
      return
    }
    const current = detailResource.value
    if (!current) {
      return
    }
    stoppedAiMetadataKeys.delete(resourceKey(current))
    void loadFullResource(ports, current).then((full) => {
      if (full && resourceKey(full) === detailKey.value) {
        void maybeStartAiMetadataExtract(ports, deps, full)
      }
    })
  }

  const openResourceDetail = (ports: IBookshelfPorts, deps: ExtractAiMetadataDeps, resource: BookshelfItem) => {
    detailKey.value = resourceKey(resource)
    pinDetailCover(ports, resource)
    void loadFullResource(ports, resource).then((full) => {
      if (full && resourceKey(full) === detailKey.value) {
        void maybeStartAiMetadataExtract(ports, deps, full)
      }
    })
  }

  const closeResourceDetail = () => {
    coverCache.unpin()
    detailKey.value = ''
    void cancelAiMetadataExtract(false)
  }

  const coverSrc = (resource: BookshelfItem) => {
    void coverEpoch.value
    const simpleId = resource.simpleId
    if (simpleId) {
      const cached = coverCache.get(simpleId)
      if (cached) {
        return cached
      }
    }
    return resource.remoteCover?.trim() || ''
  }

  const isCoverExtracting = (resource: BookshelfItem) =>
    needsCoverExtract(resource) && isExtractingCover(resource, extractingSimpleId.value)

  const setKeyword = (value: string) => {
    keyword.value = value
  }

  const setShelfSearchOpen = (value: boolean) => {
    isShelfSearchOpen.value = value
  }

  const setShelfFilter = (value: BookshelfShelfFilter) => {
    if (isImporting.value) {
      importKeepsUserFilter = true
    }
    if (isLibraryFilter(value)) {
      libraryShelfFilter.value = value
    }
    shelfFilter.value = value
    persistPrefs()
  }

  const setShowSyncBadge = (value: boolean) => {
    showSyncBadge.value = value
    persistPrefs()
  }

  const setShowContinueReading = (value: boolean) => {
    showContinueReading.value = value
    persistPrefs()
  }

  const markContinueReadingDismissHintShown = () => {
    if (continueReadingDismissHintShown.value) {
      return
    }
    continueReadingDismissHintShown.value = true
    persistPrefs()
  }

  const markFolderSwipeHintShown = () => {
    if (folderSwipeHintShown.value) {
      return
    }
    folderSwipeHintShown.value = true
    persistPrefs()
  }

  const markFolderReorderHintShown = () => {
    if (folderReorderHintShown.value) {
      return
    }
    folderReorderHintShown.value = true
    persistPrefs()
  }

  const setFolderTreeWidth = (width: number, persist = true) => {
    const next = clampFolderTreeWidth(width)
    if (next === folderTreeWidth.value) {
      if (persist) {
        persistPrefs()
      }
      return
    }
    folderTreeWidth.value = next
    if (persist) {
      persistPrefs()
    }
  }

  const setSelectedFolder = (id: string) => {
    selectedFolderId.value = id
    persistPrefs()
  }

  const setFolderDrawerOpen = (value: boolean, persist = true) => {
    isFolderDrawerOpen.value = value
    if (persist) {
      persistPrefs()
    }
  }

  const setMobileFolderSheetOpen = (value: boolean) => {
    isMobileFolderSheetOpen.value = value
  }

  let closeSheetKeepsSelection = false

  const closeMobileFolderSheetKeepingSelection = () => {
    closeSheetKeepsSelection = true
    setMobileFolderSheetOpen(false)
    closeSheetKeepsSelection = false
  }

  const dismissFolderList = () => {
    if (closeSheetKeepsSelection || isMobileFolderBrowse.value) {
      closeSheetKeepsSelection = false
      setMobileFolderSheetOpen(false)
      return
    }
    setSelectedFolder(ALL_FOLDER_ID)
    setFolderDrawerOpen(false)
    setMobileFolderSheetOpen(false)
  }

  const beginMobileFolderBrowse = () => {
    if (isMobileFolderBrowse.value) {
      return
    }
    shelfFilterBeforeFolderBrowse = shelfFilter.value
    if (shelfFilter.value !== 'all') {
      shelfFilter.value = 'all'
    }
    isMobileFolderBrowse.value = true
  }

  const endMobileFolderBrowse = (keepFolder = false) => {
    const previous = shelfFilterBeforeFolderBrowse
    const hadSession = previous != null || isMobileFolderBrowse.value
    if (!hadSession) {
      return
    }
    shelfFilterBeforeFolderBrowse = null
    isMobileFolderBrowse.value = false
    let changed = false
    if (!keepFolder && selectedFolderId.value !== ALL_FOLDER_ID) {
      selectedFolderId.value = ALL_FOLDER_ID
      changed = true
    }
    if (previous != null && shelfFilter.value !== previous) {
      shelfFilter.value = previous
      changed = true
    }
    if (changed) {
      persistPrefs()
    }
  }

  const setResourceDetailPinned = (value: boolean, persist = true) => {
    isResourceDetailPinned.value = value
    if (persist) {
      persistPrefs()
    }
  }

  const setResourceDetailWidth = (width: number, persist = true) => {
    const next = clampResourceDetailWidth(width)
    if (next === resourceDetailWidth.value) {
      if (persist) {
        persistPrefs()
      }
      return
    }
    resourceDetailWidth.value = next
    if (persist) {
      persistPrefs()
    }
  }

  const isFolderExpanded = (id: string) => expandedFolderIds.value.includes(id)

  const toggleFolderExpanded = (id: string) => {
    if (expandedFolderIds.value.includes(id)) {
      expandedFolderIds.value = expandedFolderIds.value.filter((item) => item !== id)
      return
    }
    expandedFolderIds.value = [...expandedFolderIds.value, id]
  }

  const createFolder = async (ports: IBookshelfPorts, name: string, parentId: string | null = null) => {
    const store = getFolderStore(ports)
    const trimmed = name.trim()
    if (!store || !trimmed) {
      return undefined
    }
    const saved = await store.add(await getOwnerId(ports), {
      parentId,
      name: trimmed,
      sortOrder: nextFolderSortOrder(folders.value, parentId),
    })
    folders.value = [...folders.value, saved]
    if (parentId) {
      if (!expandedFolderIds.value.includes(parentId)) {
        expandedFolderIds.value = [...expandedFolderIds.value, parentId]
      }
    }
    return saved
  }

  const renameFolder = async (ports: IBookshelfPorts, id: string, name: string) => {
    const store = getFolderStore(ports)
    const trimmed = name.trim()
    const current = folders.value.find((folder) => folder.id === id)
    if (!store || !trimmed || !current) {
      return
    }
    const next = { ...current, name: trimmed, updateDate: Date.now() }
    await store.update(await getOwnerId(ports), next)
    folders.value = folders.value.map((folder) => (folder.id === id ? next : folder))
  }

  const deleteFolder = async (ports: IBookshelfPorts, id: string) => {
    const store = getFolderStore(ports)
    const resourceStore = getResourceStore(ports)
    if (!store) {
      return
    }
    const removedIds = [id, ...collectDescendantIds(folders.value, id)]
    const removed = new Set(removedIds)
    const ownerId = await getOwnerId(ports)
    if (resourceStore) {
      for (const resource of resources.value) {
        if (!resource.folderId || !removed.has(resource.folderId) || resource.id == null) {
          continue
        }
        const next = { ...resource, folderId: undefined }
        await resourceStore.update(ownerId, next as Resource)
        commitListItem(next)
      }
    }
    for (const folderId of removedIds) {
      await store.delete(ownerId, folderId)
    }
    folders.value = folders.value.filter((folder) => !removed.has(folder.id))
    expandedFolderIds.value = expandedFolderIds.value.filter((item) => !removed.has(item))
    if (removed.has(selectedFolderId.value)) {
      selectedFolderId.value = ALL_FOLDER_ID
      persistPrefs()
    }
  }

  const moveFolder = async (ports: IBookshelfPorts, sourceId: string, targetId: string, position: FolderDropPosition) => {
    const store = getFolderStore(ports)
    if (!store) {
      return
    }
    const updates = planFolderMove(folders.value, sourceId, targetId, position)
    if (updates.length === 0) {
      return
    }
    const ownerId = await getOwnerId(ports)
    for (const folder of updates) {
      await store.update(ownerId, folder)
    }
    const byId = new Map(updates.map((folder) => [folder.id, folder]))
    folders.value = folders.value.map((folder) => byId.get(folder.id) ?? folder)
    if (
      position === 'inside' &&
      targetId !== ALL_FOLDER_ID &&
      targetId !== UNCATEGORIZED_FOLDER_ID &&
      !expandedFolderIds.value.includes(targetId)
    ) {
      expandedFolderIds.value = [...expandedFolderIds.value, targetId]
    }
  }

  const moveResourcesToFolder = async (ports: IBookshelfPorts, folderId: string | null,
    targets?: readonly BookshelfItem[],) => {
    const store = getResourceStore(ports)
    if (!store) {
      return 0
    }
    const nextFolderId = folderId || undefined
    const selected = new Set(
      targets
        ? targets.map((resource) => resourceKey(resource))
        : selectedIds.value,
    )
    const ownerId = await getOwnerId(ports)
    let count = 0
    for (const resource of resources.value) {
      if (!selected.has(resourceKey(resource)) || resource.id == null) {
        continue
      }
      const next = { ...resource, folderId: nextFolderId }
      await store.update(ownerId, next as Resource)
      commitListItem(next)
      count += 1
    }
    if (count > 0 && isCurrentSelection(targets)) {
      setEditing(false)
    }
    return count
  }

  const isCurrentSelection = (targets?: readonly BookshelfItem[]) => {
    if (!targets) {
      return true
    }
    if (targets.length !== selectedIds.value.length) {
      return false
    }
    const selected = new Set(selectedIds.value)
    return targets.every((resource) => selected.has(resourceKey(resource)))
  }

  const setDisplayMode = (mode: BookshelfDisplayMode) => {
    displayMode.value = mode
    persistPrefs()
  }

  const setListMultiColumn = (value: boolean) => {
    listMultiColumn.value = value
    persistPrefs()
  }

  const changeSort = (field: BookshelfSortField) => {
    if (sortField.value === field) {
      sortType.value = sortType.value === 'asc' ? 'desc' : 'asc'
    } else {
      sortField.value = field
    }
    persistPrefs()
  }

  const setEditing = (value: boolean) => {
    isEditing.value = value
    if (!value) {
      selectedIds.value = []
    }
  }

  const toggleEditing = () => {
    setEditing(!isEditing.value)
  }

  const isSelected = (resource: BookshelfItem) => selectedIds.value.includes(resourceKey(resource))

  const toggleSelected = (resource: BookshelfItem) => {
    const key = resourceKey(resource)
    if (selectedIds.value.includes(key)) {
      selectedIds.value = selectedIds.value.filter((id) => id !== key)
      return
    }
    selectedIds.value = [...selectedIds.value, key]
  }

  const toggleSelectAll = () => {
    if (isSelectAll.value) {
      selectedIds.value = []
      return
    }
    selectedIds.value = filteredResources.value.map((item) => resourceKey(item))
  }

  const deleteSelected = async (ports: IBookshelfPorts) => {
    const selected = new Set(selectedIds.value)
    const targets = resources.value.filter((item) => selected.has(resourceKey(item)))
    coverQueue.cancel(
      targets.flatMap((resource) => resource.simpleId ? [resource.simpleId] : []),
    )
    const synchronizer = ports ? ports.cloudSynchronizer : undefined
    synchronizer?.holdSync()
    try {
      for (const resource of targets) {
        await deleteResource(ports, resource)
      }
      setEditing(false)
      return targets.length
    } finally {
      await synchronizer?.releaseSync()
    }
  }

  return {
    resources,
    extractingSimpleId,
    keyword,
    isShelfSearchOpen,
    setShelfSearchOpen,
    isLoading,
    isInitialLoading,
    isImporting,
    importProgress,
    isImportPanelOpen,
    importPanelFolderId,
    externalShelfOffer,
    isAddingExternalToShelf,
    errorMessage,
    displayMode,
    sortField,
    sortType,
    listMultiColumn,
    shelfFilter,
    libraryShelfFilter,
    libraryResources,
    importedResources,
    selectedFolderId,
    resolvedFolderId,
    showSyncBadge,
    showContinueReading,
    continueReadingDismissHintShown,
    folderSwipeHintShown,
    folderReorderHintShown,
    folderTreeWidth,
    folders,
    folderTree,
    expandedFolderIds,
    isFolderDrawerOpen,
    isMobileFolderSheetOpen,
    isMobileFolderBrowse,
    beginMobileFolderBrowse,
    endMobileFolderBrowse,
    isResourceDetailPinned,
    resourceDetailWidth,
    autoEnrichBookDetails,
    isAutoEnrichSettingsOpen,
    aiMetadataJob,
    isEditing,
    detailKey,
    detailResource,
    selectedIds,
    selectedCount,
    isSelectAll,
    filteredResources,
    canChooseDirectories: (ports: IBookshelfPorts) =>
      ports.supportChooseDirectories?.() === true,
    loadResources,
    bindShelfEvents,
    finishInitialShelf,
    readColdStartResume,
    loadFolders,
    importFiles,
    runImportBatch,
    saveImportedResource,
    settleOpenedProvisional,
    importFolders,
    importHandles,
    importDirectoryHandles,
    openImportPanel,
    closeImportPanel,
    cancelImport,
    openFile,
    openExternalFile,
    consumeExternalOpenOffer,
    requestAddOpenedBookToShelf,
    acceptExternalShelfOffer,
    declineExternalShelfOffer,
    openResource,
    loadFullResource,
    updateResourceFields,
    updateResourceDetailFields,
    setResourceManualReadStatus,
    markSelectedReadStatus,
    setResourceAllowSync,
    markSelectedAllowSync,
    revokeBooksOutsideSelectedScope,
    setCustomCover,
    deleteResource,
    prepareCover,
    coverSrc,
    isCoverExtracting,
    applyCoverExtractResult,
    setKeyword,
    setShelfFilter,
    setShowSyncBadge,
    setShowContinueReading,
    markContinueReadingDismissHintShown,
    markFolderSwipeHintShown,
    markFolderReorderHintShown,
    setFolderTreeWidth,
    setSelectedFolder,
    setFolderDrawerOpen,
    setMobileFolderSheetOpen,
    closeMobileFolderSheetKeepingSelection,
    dismissFolderList,
    setResourceDetailPinned,
    setResourceDetailWidth,
    setAutoEnrichBookDetails,
    openAutoEnrichSettings,
    closeAutoEnrichSettings,
    maybeStartAiMetadataExtract,
    retryAiMetadataExtract,
    stopAiMetadataExtract,
    isFolderExpanded,
    toggleFolderExpanded,
    createFolder,
    renameFolder,
    deleteFolder,
    moveFolder,
    moveResourcesToFolder,
    setDisplayMode,
    setListMultiColumn,
    changeSort,
    openResourceDetail,
    closeResourceDetail,
    setEditing,
    toggleEditing,
    isSelected,
    toggleSelected,
    toggleSelectAll,
    deleteSelected,
  }
})
