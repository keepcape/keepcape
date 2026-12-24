<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowLeft, Check, FileText, Folder, LoaderCircle, Plus, Search, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useMobileHistoryStack, type HistoryTarget } from '@/composables/useMobileHistoryStack'
import { useLocale } from '@/i18n'
import { formatLocaleDate } from '@/lib/formatDisplayDate'
import { toErrorMessage } from '@/lib/toErrorMessage'
import { DomNotifier } from '@/notifier/DomNotifier'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { importOpdsBooks } from '@/bookshelf/opds/importOpdsFiles'
import { bookshelfImportFrom } from '@/bookshelf/IBookshelfImport'
import { shelfPorts } from '@/components/bookshelf/shelfPorts'
import type { OpdsPickedBook } from '@/bookshelf/opds/opds'
import type { NetdiskEntry, NetdiskPage } from '@/netdisk/INetdisk'
import { getHostContext } from '@/hostContext'
import {
  collapseOpdsCrumbs,
  opdsCachedEntries,
  opdsHasMore,
  opdsNextPageUrl,
  opdsSearchUrl,
  storeOpdsFolderPage,
  type OpdsCrumb,
  type OpdsEntry,
  type OpdsFeedPage,
  type OpdsFeedSearch,
  type OpdsFolderCache,
} from '@/bookshelf/opds/opdsFeed'

type OpdsPathCrumb = OpdsCrumb & {
  history?: HistoryTarget
}

const props = defineProps<{
  catalogUrl: string
  catalogTitle: string
  accept?: string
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

const opdsPageFromNetdisk = (page: NetdiskPage): OpdsFeedPage => ({
  entries: page.entries.map((entry: NetdiskEntry) => ({
    id: entry.id,
    title: entry.name,
    author: entry.author ?? '',
    summary: '',
    publisher: '',
    issueDate: entry.modifiedAt,
    coverUrl: entry.coverUrl ?? '',
    isFolder: entry.isFolder,
    feedUrl: entry.isFolder ? entry.id : undefined,
    downloadUrl: entry.downloadUrl,
    extension: entry.extension,
  })),
  nextUrl: page.nextCursor,
  search: page.searchTemplate || page.searchDescriptorUrl
    ? { template: page.searchTemplate, descriptorUrl: page.searchDescriptorUrl }
    : undefined,
})

const path = ref<OpdsPathCrumb[]>([{ id: props.catalogUrl, name: props.catalogTitle }])
const folderCache = new Map<string, OpdsFolderCache>()
const entries = ref<OpdsEntry[]>([])
const selectedIds = ref<string[]>([])
const isSelecting = ref(false)
const phase = ref<'loading' | 'ready' | 'error'>('loading')
const errorMessage = ref('')
const isLoadingMore = ref(false)
const ellipsisOpen = ref(false)
const PRELOAD_DISTANCE = 200

const listScroller = ref<HTMLElement | null>(null)
const searchTemplate = ref('')
const searchKeyword = ref('')
const searchFeedUrl = ref('')
type OpdsSearchSnapshot = {
  keyword: string
  feedUrl: string
  template: string
}
const searchByBrowseUrl = new Map<string, OpdsSearchSnapshot>()
let request: AbortController | undefined
let searchRequest: AbortController | undefined
let searchTimer = 0
let showSerial = 0
/** Feed whose page request is in flight. */
let loadingFeedUrl: string | null = null
let disposed = false

const distanceToBottom = (element: HTMLElement) =>
  element.scrollHeight - element.scrollTop - element.clientHeight

const nearListBottom = (element: HTMLElement) => distanceToBottom(element) <= PRELOAD_DISTANCE

const browseFeedUrl = computed(() => path.value[path.value.length - 1]?.id ?? props.catalogUrl)
const listFeedUrl = computed(() => searchFeedUrl.value || browseFeedUrl.value)
const crumbViews = computed(() => collapseOpdsCrumbs(path.value))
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
const books = computed(() => entries.value.filter((entry) => !entry.isFolder && entry.downloadUrl))
const failedCovers = ref(new Set<string>())

const publicationDate = (value: string) => {
  const trimmed = value.trim()
  if (!trimmed) {
    return ''
  }
  const dated = trimmed.match(/^(\d{4}(?:-\d{2}(?:-\d{2})?)?)(?:$|T|\s)/)
  return formatLocaleDate(dated?.[1] ?? trimmed, language.value)
}

const biblioText = (entry: OpdsEntry) =>
  [entry.publisher, publicationDate(entry.issueDate)].filter(Boolean).join(' · ')

const MIN_COVER_EDGE = 64

const hasCover = (entry: OpdsEntry) =>
  !entry.isFolder && Boolean(entry.coverUrl) && !failedCovers.value.has(entry.coverUrl)

const markCoverFailed = (url: string) => {
  if (!url || failedCovers.value.has(url)) {
    return
  }
  const next = new Set(failedCovers.value)
  next.add(url)
  failedCovers.value = next
}

const onCoverLoad = (event: Event, url: string) => {
  const image = event.target
  if (!(image instanceof HTMLImageElement)) {
    return
  }
  if (
    image.naturalWidth > 0 &&
    image.naturalHeight > 0 &&
    (image.naturalWidth < MIN_COVER_EDGE || image.naturalHeight < MIN_COVER_EDGE)
  ) {
    markCoverFailed(url)
  }
}

const allBooksSelected = computed(
  () => books.value.length > 0 && books.value.every((entry) => selectedIds.value.includes(entry.id)),
)
const isInSubfolder = computed(() => path.value.length > 1)
const hasMore = computed(() => opdsHasMore(folderCache.get(listFeedUrl.value)))

const isAbortError = (error: unknown) => error instanceof Error && error.name === 'AbortError'

const scrollOffsets = new Map<string, number>()

const rememberScroll = (feedUrl: string) => {
  const scroller = listScroller.value
  if (!scroller) {
    return
  }
  scrollOffsets.set(feedUrl, scroller.scrollTop)
}

const applyScroll = async (feedUrl: string, serial: number) => {
  await nextTick()
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve())
  })
  const scroller = listScroller.value
  if (!scroller || disposed || serial !== showSerial || listFeedUrl.value !== feedUrl) {
    return
  }
  scroller.scrollTop = scrollOffsets.get(feedUrl) ?? 0
}

const clearSelection = () => {
  selectedIds.value = []
}

const exitSelecting = () => {
  isSelecting.value = false
  selectedIds.value = []
}

const fillIfShort = async (feedUrl: string, serial: number) => {
  await nextTick()
  const scroller = listScroller.value
  if (disposed || serial !== showSerial || !scroller) {
    return
  }
  if (!nearListBottom(scroller)) {
    return
  }
  if (!opdsHasMore(folderCache.get(feedUrl))) {
    return
  }
  await loadNextPage(feedUrl, serial)
}

const loadNextPage = async (feedUrl: string, serial: number) => {
  const cache = folderCache.get(feedUrl)
  if (!opdsHasMore(cache) || loadingFeedUrl === feedUrl) {
    return
  }
  const url = opdsNextPageUrl(feedUrl, cache)
  if (!url) {
    return
  }
  loadingFeedUrl = feedUrl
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
    const page = opdsPageFromNetdisk(
      await getHostContext().services.opds.list({
        folderId: feedUrl,
        cursor: cache?.pages.length ? url : undefined,
        signal: current.signal,
      }),
    )
    if (disposed || serial !== showSerial || listFeedUrl.value !== feedUrl) {
      return
    }
    const next = storeOpdsFolderPage(folderCache.get(feedUrl), page)
    folderCache.set(feedUrl, next)
    entries.value = opdsCachedEntries(next)
    phase.value = 'ready'
    void syncSearchTemplate(feedUrl, next.search, serial)
  } catch (error) {
    if (disposed || serial !== showSerial || isAbortError(error)) {
      return
    }
    if (!folderCache.get(feedUrl)?.pages.length) {
      entries.value = []
      errorMessage.value = toErrorMessage(error)
      phase.value = 'error'
    }
  } finally {
    if (loadingFeedUrl === feedUrl) {
      loadingFeedUrl = null
    }
    isLoadingMore.value = false
  }
  if (!disposed && serial === showSerial && phase.value === 'ready') {
    await fillIfShort(feedUrl, serial)
  }
}

const showCurrentFeed = async () => {
  const serial = ++showSerial
  request?.abort()
  loadingFeedUrl = null
  const feedUrl = listFeedUrl.value
  const cache = folderCache.get(feedUrl)
  if (cache && cache.pages.length > 0) {
    entries.value = opdsCachedEntries(cache)
    phase.value = 'ready'
    errorMessage.value = ''
    void syncSearchTemplate(feedUrl, cache.search, serial)
    await applyScroll(feedUrl, serial)
    if (disposed || serial !== showSerial) {
      return
    }
    await fillIfShort(feedUrl, serial)
    return
  }
  entries.value = []
  await loadNextPage(feedUrl, serial)
  if (!disposed && serial === showSerial) {
    await applyScroll(feedUrl, serial)
  }
}

const rememberSearch = () => {
  const browseUrl = browseFeedUrl.value
  const keyword = searchKeyword.value
  const feedUrl = searchFeedUrl.value
  if (!keyword.trim() || !feedUrl) {
    searchByBrowseUrl.delete(browseUrl)
    return
  }
  searchByBrowseUrl.set(browseUrl, {
    keyword,
    feedUrl,
    template: searchTemplate.value,
  })
}

const activateSearch = (browseUrl: string) => {
  const saved = searchByBrowseUrl.get(browseUrl)
  searchKeyword.value = saved?.keyword ?? ''
  searchFeedUrl.value = saved?.feedUrl ?? ''
  searchTemplate.value = saved?.template ?? ''
}

/** Match the field to its result URL, then store it on the catalog being left. */
const leaveSearchScope = () => {
  window.clearTimeout(searchTimer)
  searchRequest?.abort()
  const template = searchTemplate.value
  const keyword = searchKeyword.value.trim()
  if (!template || !keyword) {
    searchFeedUrl.value = ''
  } else {
    const url = opdsSearchUrl(template, keyword)
    if (url) {
      searchFeedUrl.value = url
    }
  }
  rememberSearch()
}

const syncSearchTemplate = async (feedUrl: string, search: OpdsFeedSearch | undefined, serial: number) => {
  searchRequest?.abort()
  if (search?.template) {
    if (!disposed && serial === showSerial && listFeedUrl.value === feedUrl) {
      searchTemplate.value = search.template
    }
    return
  }
  if (!search?.descriptorUrl) {
    if (!disposed && serial === showSerial && listFeedUrl.value === feedUrl) {
      searchTemplate.value = ''
    }
    return
  }
  const current = new AbortController()
  searchRequest = current
  try {
    const template = search.template ?? ''
    if (disposed || serial !== showSerial || listFeedUrl.value !== feedUrl) {
      return
    }
    searchTemplate.value = template
  } catch (error) {
    if (disposed || serial !== showSerial || isAbortError(error)) {
      return
    }
    if (listFeedUrl.value === feedUrl) {
      searchTemplate.value = ''
    }
  }
}

const applySearchNow = () => {
  window.clearTimeout(searchTimer)
  const template = searchTemplate.value
  const keyword = searchKeyword.value.trim()
  if (!template || !keyword) {
    if (!searchFeedUrl.value) {
      rememberSearch()
      return
    }
    searchFeedUrl.value = ''
    rememberSearch()
    void showCurrentFeed()
    return
  }
  const url = opdsSearchUrl(template, keyword)
  if (!url) {
    return
  }
  if (url === searchFeedUrl.value) {
    rememberSearch()
    return
  }
  if (!searchFeedUrl.value) {
    rememberScroll(browseFeedUrl.value)
  }
  if (listScroller.value) {
    listScroller.value.scrollTop = 0
  }
  exitSelecting()
  searchFeedUrl.value = url
  rememberSearch()
  void showCurrentFeed()
}

const onSearchInput = (value: string) => {
  searchKeyword.value = value
  window.clearTimeout(searchTimer)
  if (!value.trim()) {
    applySearchNow()
    return
  }
  searchTimer = window.setTimeout(applySearchNow, 400)
}

const popOneFolder = () => {
  if (path.value.length <= 1) {
    return
  }
  leaveSearchScope()
  path.value = path.value.slice(0, -1)
  activateSearch(browseFeedUrl.value)
  exitSelecting()
  ellipsisOpen.value = false
  if (disposed) {
    return
  }
  void showCurrentFeed()
}

const onOpenFolder = (entry: OpdsEntry) => {
  if (!entry.feedUrl) {
    return
  }
  rememberScroll(listFeedUrl.value)
  if (listScroller.value) {
    listScroller.value.scrollTop = 0
  }
  leaveSearchScope()
  exitSelecting()
  ellipsisOpen.value = false
  const history: HistoryTarget = {}
  path.value = [...path.value, { id: entry.feedUrl, name: entry.title, history }]
  activateSearch(browseFeedUrl.value)
  pushHistoryState(history, popOneFolder)
  void showCurrentFeed()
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

const toggleBook = (id: string) => {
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
  if (allBooksSelected.value) {
    clearSelection()
    return
  }
  selectedIds.value = books.value.map((entry) => entry.id)
}

const onRowClick = (entry: OpdsEntry) => {
  if (entry.isFolder) {
    onOpenFolder(entry)
    return
  }
  if (bookshelf.isImporting || !entry.downloadUrl) {
    return
  }
  if (!isSelecting.value) {
    isSelecting.value = true
    selectedIds.value = [entry.id]
    return
  }
  toggleBook(entry.id)
}

const onImport = async () => {
  const picked: OpdsPickedBook[] = books.value
    .filter((entry) => selectedIds.value.includes(entry.id) && entry.downloadUrl && entry.extension)
    .map((entry) => ({
      id: entry.id,
      title: entry.title,
      downloadUrl: entry.downloadUrl ?? '',
      extension: entry.extension ?? '',
    }))
  if (picked.length === 0 || bookshelf.isImporting) {
    return
  }
  try {
    const imported = await importOpdsBooks(
      getHostContext().services.opds,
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
    notifier.error(t('bookshelf.importOpdsDownloadFailed', 'Could not download this book.'), {
      duration: 5000,
    })
  } catch (error) {
    notifier.error(toErrorMessage(error))
  }
}

const onRetry = () => {
  folderCache.delete(listFeedUrl.value)
  void showCurrentFeed()
}

const maybeLoadMore = (element: HTMLElement | null) => {
  if (!element || !nearListBottom(element) || phase.value !== 'ready' || bookshelf.isImporting) {
    return
  }
  void loadNextPage(listFeedUrl.value, showSerial)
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

onMounted(() => {
  void showCurrentFeed()
})

onBeforeUnmount(() => {
  disposed = true
  showSerial += 1
  window.clearTimeout(searchTimer)
  request?.abort()
  searchRequest?.abort()
  listScroller.value?.removeEventListener('scroll', onListScroll)
  const rootChild = path.value[1]
  if (rootChild?.history && !rootChild.history.closed) {
    historyBack(rootChild.history)
  }
  folderCache.clear()
  scrollOffsets.clear()
})
</script>

<template>
  <div
    class="relative flex min-h-0 flex-1 flex-col"
    data-id="bookshelf-opds-browser"
  >
    <div class="flex shrink-0 items-center gap-1 border-b px-2 py-2">
      <div
        v-if="isSelecting"
        class="flex min-w-0 flex-1 items-center justify-center gap-4"
        data-id="bookshelf-opds-selection"
      >
        <Button
          type="button"
          size="sm"
          variant="ghost"
          class="bg-muted px-2 text-muted-foreground hover:bg-accent hover:text-foreground"
          data-id="bookshelf-opds-cancel"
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
          data-id="bookshelf-opds-select-all"
          :disabled="books.length === 0 || bookshelf.isImporting"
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
          data-id="bookshelf-opds-up"
          :title="
            isInSubfolder
              ? t('bookshelf.importOpdsUp', 'Parent catalog')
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
            :aria-label="t('bookshelf.importOpdsPath', 'Catalog path')"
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
                data-id="bookshelf-opds-ellipsis"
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
                :data-id="`bookshelf-opds-crumb-${item.index}`"
                @click="onJump(item.index)"
              >
                {{ item.name }}
              </button>
            </template>
            <div
              v-if="ellipsisOpen && hiddenCrumbs.length > 0"
              class="absolute start-0 top-full z-30 mt-1 flex max-h-48 min-w-40 flex-col overflow-y-auto rounded-md border bg-popover p-1 shadow-md"
              data-id="bookshelf-opds-ellipsis-menu"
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
            data-id="bookshelf-opds-destination"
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
        data-id="bookshelf-opds-leave"
        :title="t('bookshelf.importOpdsLeave', 'Leave catalog')"
        :disabled="bookshelf.isImporting"
        @click="emit('close')"
      >
        <X class="size-4" />
      </Button>
    </div>

    <div
      v-if="searchTemplate"
      class="flex shrink-0 px-3 py-2"
      data-id="bookshelf-opds-search"
    >
      <div
        class="flex h-8 w-full items-center gap-2 rounded-md bg-muted/50 px-2"
        :class="isSelecting ? 'opacity-60' : ''"
      >
        <Search class="size-4 shrink-0 text-muted-foreground" />
        <input
          class="h-full min-w-0 flex-1 appearance-none bg-transparent text-sm outline-none disabled:cursor-not-allowed"
          type="search"
          data-id="bookshelf-opds-search-input"
          :value="searchKeyword"
          :placeholder="t('bookshelf.importOpdsSearch', 'Search this catalog')"
          :aria-label="t('bookshelf.importOpdsSearch', 'Search this catalog')"
          :disabled="bookshelf.isImporting || isSelecting"
          @input="onSearchInput(($event.target as HTMLInputElement).value)"
          @keydown.enter.prevent="applySearchNow"
        >
      </div>
    </div>

    <div
      ref="listScroller"
      :class="[
        'min-h-0 flex-1 overflow-auto overscroll-contain',
        THIN_SCROLLBAR_CLASS,
        isSelecting ? 'pb-24' : '',
      ]"
    >
      <div
        v-if="phase === 'loading'"
        class="flex justify-center px-3 py-8 text-muted-foreground"
      >
        <LoaderCircle class="size-5 animate-spin" />
      </div>
      <div
        v-else-if="phase === 'error'"
        class="px-3 py-8 text-center"
      >
        <p class="text-sm text-muted-foreground">{{ errorMessage }}</p>
        <Button
          class="mt-3"
          type="button"
          size="sm"
          variant="outline"
          data-id="bookshelf-opds-retry"
          @click="onRetry"
        >
          {{ t('bookshelf.importOpdsRetry', 'Try again') }}
        </Button>
      </div>
      <p
        v-else-if="entries.length === 0"
        class="px-3 py-8 text-center text-sm text-muted-foreground"
        data-id="bookshelf-opds-empty"
      >
        {{ t('bookshelf.importOpdsEmptyFolder', 'This catalog has no books.') }}
      </p>
      <div v-else>
        <button
          v-for="entry in entries"
          :key="entry.id"
          class="flex w-full items-start gap-3 px-3 py-2.5 text-start hover:bg-accent disabled:pointer-events-none"
          type="button"
          :disabled="bookshelf.isImporting"
          :data-id="`bookshelf-opds-row-${entry.id}`"
          @click="onRowClick(entry)"
        >
          <img
            v-if="hasCover(entry)"
            :src="entry.coverUrl"
            alt=""
            draggable="false"
            class="h-25 w-20 shrink-0 rounded-[3px] object-cover [-webkit-user-drag:none]"
            @load="onCoverLoad($event, entry.coverUrl)"
            @error="markCoverFailed(entry.coverUrl)"
          >
          <span
            v-else
            class="mt-0.5 flex size-6 shrink-0 items-center justify-center"
          >
            <Folder
              v-if="entry.isFolder"
              class="size-5 text-muted-foreground"
            />
            <FileText
              v-else
              class="size-5 text-muted-foreground"
            />
          </span>
          <span class="min-w-0 flex-1">
            <span class="line-clamp-2 text-sm leading-5">{{ entry.title }}</span>
            <span
              v-if="entry.author"
              class="mt-0.5 block truncate text-xs leading-4 text-muted-foreground"
            >
              {{ entry.author }}
            </span>
            <span
              v-if="biblioText(entry)"
              class="mt-0.5 block truncate text-xs leading-4 text-muted-foreground"
            >
              {{ biblioText(entry) }}
            </span>
            <span
              v-if="entry.summary"
              class="mt-0.5 line-clamp-3 text-xs leading-4 text-muted-foreground"
            >
              {{ entry.summary }}
            </span>
          </span>
          <span
            v-if="isSelecting && entry.downloadUrl"
            class="ms-auto mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full shadow-sm"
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
        </button>
        <div
          v-if="hasMore"
          class="flex h-12 items-center justify-center text-muted-foreground"
          data-id="bookshelf-opds-more"
        >
          <LoaderCircle
            v-if="isLoadingMore"
            class="size-4 animate-spin"
          />
        </div>
      </div>
    </div>

    <div
      v-if="isSelecting"
      class="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[calc(var(--safe-gutter)+var(--safe-b))] pt-2"
    >
      <Button
        type="button"
        variant="ghost"
        class="opds-batch-bar pointer-events-auto h-auto min-w-32 gap-1.5 rounded-full border bg-popover/95 px-4 py-3 text-popover-foreground shadow-[0_-8px_24px_rgba(0,0,0,0.12)] backdrop-blur-sm hover:bg-accent"
        data-id="bookshelf-opds-import"
        :disabled="selectedIds.length === 0 || bookshelf.isImporting || phase !== 'ready'"
        @click="onImport"
      >
        <Plus class="size-4" />
        {{ t('bookshelf.importOpdsImport', 'Import') }}
      </Button>
    </div>
  </div>
</template>

<style scoped>
.opds-batch-bar {
  animation: opds-batch-bar-up 0.24s cubic-bezier(0.4, 0, 0.2, 1);
}

@keyframes opds-batch-bar-up {
  from {
    transform: translateY(100%);
    opacity: 0;
  }
}
</style>
