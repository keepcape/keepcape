<script setup lang="ts">
import { EventNames, Theme, type Reader } from '@foxycape/core/kernal'
import type { IMarker } from '@/services/mark/IMarker'
import { markMatchesKeyword, type Mark } from '@/services/mark/Mark'
import { ArrowUpDown, Search, X } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { DynamicScroller, DynamicScrollerItem } from 'vue-virtual-scroller'
import 'vue-virtual-scroller/index.css'
import { Button } from '@/components/ui/button'
import { useDismissOnOutside, useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { hasNoteValue } from './markListFilter'
import {
  flattenMarkGroups,
  groupAndSortMarks,
  type MarkListRow,
  type MarkSortMode,
} from './markListGroup'
import type { AnnotationShareRequest } from './annotationShare'
import NoteListItem from './NoteListItem.vue'

type SortOption = {
  mode: MarkSortMode
  label: string
}

const props = defineProps<{
  reader: Reader | null
  marker?: IMarker | null
}>()

const { t } = useLocale()
const keyword = ref('')
const marks = ref<Mark[]>([])
const loading = ref(true)
const sortMode = ref<MarkSortMode>('progress')
const searchOpen = ref(false)
const sortMenuOpen = ref(false)
const searchInputEl = ref<HTMLInputElement | null>(null)
const sortMenuRoot = ref<HTMLElement | null>(null)

const emit = defineEmits<{
  close: []
  openNotes: [mark: Mark, mode: 'add' | 'list' | 'edit']
  share: [request: AnnotationShareRequest]
}>()

const ITEM_MIN_SIZE = 72
const SCROLL_BUFFER = 400
const SCROLL_TO_MARK_TOP_GAP = 30

const getMarker = () => props.marker ?? undefined

const sortOptions = computed<SortOption[]>(() => [
  {
    mode: 'progress',
    label: t('reader.sortProgressDefault', 'Default · in document'),
  },
  {
    mode: 'updateDesc',
    label: t('reader.sortUpdateDesc', 'Updated · descending'),
  },
  {
    mode: 'updateAsc',
    label: t('reader.sortUpdateAsc', 'Updated · ascending'),
  },
])

const noteMarks = computed(() => marks.value.filter((item) => hasNoteValue(item)))

const filteredMarks = computed(() =>
  noteMarks.value.filter((item) => markMatchesKeyword(item, keyword.value)),
)

const grouped = computed(() =>
  groupAndSortMarks(
    filteredMarks.value,
    sortMode.value,
    t('reader.marksUngrouped', 'Ungrouped'),
  ),
)

const scrollerRows = computed(() => flattenMarkGroups(grouped.value))
const stickyTitle = ref('')
const listRoot = ref<HTMLElement | null>(null)
const scrollerRef = ref<{
  findItemIndex?: (offset: number) => number
  getItemOffset?: (index: number) => number
  scrollToItem?: (index: number, options?: { align?: 'start' | 'center' | 'end' | 'nearest'; offset?: number }) => void
} | null>(null)
let scrollRetryTimer = 0
let loadSeq = 0

const isFilterEmpty = computed(() => Boolean(keyword.value.trim()))
const isTrulyEmpty = computed(() => noteMarks.value.length === 0 && !isFilterEmpty.value)

const emptyMessage = computed(() => {
  if (isFilterEmpty.value) {
    return t('reader.notesFilterEmpty', 'No notes match the filters')
  }
  return t('reader.notesListEmpty', 'No notes yet')
})

const findMarkRowIndex = (markId: string) =>
  scrollerRows.value.findIndex((row) => row.type === 'mark' && row.mark.markId === markId)

const scrollToMark = async (markId: string) => {
  await nextTick()
  const jump = () => {
    const index = findMarkRowIndex(markId)
    if (index < 0) {
      return
    }
    scrollerRef.value?.scrollToItem?.(index, {
      align: 'start',
      offset: -SCROLL_TO_MARK_TOP_GAP,
    })
  }
  jump()
  window.clearTimeout(scrollRetryTimer)
  scrollRetryTimer = window.setTimeout(jump, 80)
}

const loadMarks = async (scrollToMarkId?: string) => {
  const current = getMarker()
  const seq = ++loadSeq
  if (!current) {
    marks.value = []
    loading.value = false
    return
  }
  if (marks.value.length === 0) {
    loading.value = true
  }
  const nextMarks = await current.getMarks()
  if (seq !== loadSeq) {
    return
  }
  marks.value = nextMarks
  loading.value = false
  if (scrollToMarkId) {
    await scrollToMark(scrollToMarkId)
  }
}

const onDataChange = (payload: {
  dataType?: string
  action?: 'create' | 'update' | 'delete'
  items?: Mark[]
}) => {
  if (payload?.dataType !== 'mark') {
    return
  }
  const shouldScroll = payload.action === 'create' || payload.action === 'update'
  void loadMarks(shouldScroll ? payload.items?.[0]?.markId : undefined)
}

const closeSortMenu = () => {
  sortMenuOpen.value = false
}

const closeSearch = () => {
  searchOpen.value = false
}

const toggleSearch = async () => {
  searchOpen.value = !searchOpen.value
  if (searchOpen.value) {
    closeSortMenu()
    await nextTick()
    searchInputEl.value?.focus()
    return
  }
}

const toggleSortMenu = () => {
  closeSearch()
  sortMenuOpen.value = !sortMenuOpen.value
}

const applySort = (mode: MarkSortMode) => {
  sortMode.value = mode
  closeSortMenu()
}

const isSortActive = (option: SortOption) => sortMode.value === option.mode

const sizeRevisionByMarkId = ref<Record<string, number>>({})

const bumpItemSize = (markId: string) => {
  const current = sizeRevisionByMarkId.value[markId] ?? 0
  sizeRevisionByMarkId.value = {
    ...sizeRevisionByMarkId.value,
    [markId]: current + 1,
  }
}

const markRowSizeDependencies = (item: MarkListRow) => {
  if (item.type === 'header') {
    return [item.title]
  }
  return [
    item.mark.text,
    item.mark.thumbnail || '',
    item.mark.notes,
    sizeRevisionByMarkId.value[item.mark.markId] ?? 0,
  ]
}

const getScrollerEl = () =>
  listRoot.value?.querySelector<HTMLElement>('.vue-recycle-scroller') ?? null

const syncStickyTitle = () => {
  const rows = scrollerRows.value
  const scroller = scrollerRef.value
  const scrollTop = getScrollerEl()?.scrollTop ?? 0
  if (!scroller?.findItemIndex || rows.length === 0) {
    stickyTitle.value = ''
    return
  }
  const index = Math.min(
    Math.max(scroller.findItemIndex(scrollTop), 0),
    rows.length - 1,
  )
  const row = rows[index]
  if (!row?.title) {
    stickyTitle.value = ''
    return
  }
  if (row.type === 'header') {
    const offset = scroller.getItemOffset?.(index) ?? 0
    stickyTitle.value = scrollTop > offset + 1 ? row.title : ''
    return
  }
  stickyTitle.value = row.title
}

useHistoryLayer(sortMenuOpen, closeSortMenu)

useDismissOnOutside({
  isOpen: sortMenuOpen,
  getRoots: () => [sortMenuRoot.value],
  onDismiss: closeSortMenu,
})

watch(scrollerRows, async () => {
  stickyTitle.value = ''
  await nextTick()
  syncStickyTitle()
})

watch(
  () => props.reader,
  (reader, previous) => {
    previous?.events.off(EventNames.DataChange, onDataChange)
    reader?.events.on(EventNames.DataChange, onDataChange)
    void loadMarks()
  },
  { immediate: true },
)

watch(
  () => props.marker,
  () => {
    void loadMarks()
  },
)

onBeforeUnmount(() => {
  window.clearTimeout(scrollRetryTimer)
  props.reader?.events.off(EventNames.DataChange, onDataChange)
})
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <header
      v-if="noteMarks.length > 0"
      class="mx-3 mt-1.5 mb-1 flex h-8 shrink-0 items-center justify-between gap-2 rounded-md bg-muted/40 px-2 text-sm"
    >
      <template v-if="searchOpen">
        <Search class="size-3.5 shrink-0 text-muted-foreground" />
        <input
          ref="searchInputEl"
          v-model="keyword"
          type="search"
          spellcheck="false"
          class="h-8 min-w-0 flex-1 appearance-none bg-transparent text-sm outline-none"
          :placeholder="t('reader.searchNotesHint', 'Filter {count} notes', { count: noteMarks.length })"
          :aria-label="t('reader.searchNotes', 'Filter notes')"
          @keydown.escape.prevent="closeSearch"
        >
        <Button
          size="icon-sm"
          variant="ghost"
          type="button"
          class="size-8 text-muted-foreground"
          :title="t('reader.close', 'Close')"
          :aria-label="t('reader.close', 'Close')"
          @click="closeSearch"
        >
          <X class="size-3.5" />
        </Button>
      </template>
      <template v-else>
        <span
          class="min-w-0 tabular-nums text-xs text-muted-foreground ms-2"
          :aria-label="t('reader.marksTabNotes', 'Notes')"
        >
          {{ filteredMarks.length }}
        </span>
        <div class="flex shrink-0 items-center gap-1 text-muted-foreground">
          <Button
            size="icon-sm"
            :variant="Boolean(keyword.trim()) ? 'secondary' : 'ghost'"
            type="button"
            class="size-8 text-muted-foreground"
            :title="t('reader.searchNotes', 'Filter notes')"
            :aria-label="t('reader.searchNotes', 'Filter notes')"
            :aria-expanded="searchOpen"
            @click="toggleSearch"
          >
            <Search class="size-3.5" :class="keyword.trim() ? 'text-primary' : ''" />
          </Button>
          <div ref="sortMenuRoot" class="relative">
            <Button
              size="icon-sm"
              :variant="sortMenuOpen ? 'secondary' : 'ghost'"
              type="button"
              class="size-8 text-muted-foreground"
              :title="t('reader.sortMarks', 'Sort')"
              :aria-label="t('reader.sortMarks', 'Sort')"
              :aria-expanded="sortMenuOpen"
              @click="toggleSortMenu"
            >
              <ArrowUpDown class="size-3.5" />
            </Button>
            <Transition name="pop-scale">
            <div
              v-if="sortMenuOpen"
              class="pop-scale pop-origin-top-end absolute end-0 top-full z-20 mt-1 flex min-w-32 flex-col rounded-md border bg-popover px-2.5 py-3.5 gap-1.5 shadow-md"
              role="menu"
            >
              <button
                v-for="option in sortOptions"
                :key="option.mode"
                type="button"
                class="rounded-sm px-2 py-1.5 text-start text-sm font-normal hover:bg-accent whitespace-nowrap"
                :class="isSortActive(option) ? 'bg-primary/80 text-primary-foreground hover:bg-primary' : ''"
                role="menuitemradio"
                :aria-checked="isSortActive(option)"
                @click="applySort(option.mode)"
              >
                {{ option.label }}
              </button>
            </div>
            </Transition>
          </div>
        </div>
      </template>
    </header>
    <div ref="listRoot" class="relative flex min-h-0 flex-1 flex-col" @scroll.passive.capture="syncStickyTitle">
      <h3
        v-if="stickyTitle"
        class="pointer-events-none absolute inset-x-0 top-0 z-[2] bg-card px-3 py-1.5 text-xs font-normal text-muted-foreground me-[var(--scrollbar-size,10px)]"
      >
        {{ stickyTitle }}
      </h3>
      <p
        v-if="!marker"
        class="flex flex-1 items-center justify-center px-3 py-6 text-center text-sm text-muted-foreground"
      >
        {{ t('reader.marksUnavailable', 'Annotations are not available for this format') }}
      </p>
      <p
        v-else-if="loading"
        class="flex flex-1 items-center justify-center px-3 py-6 text-center text-sm text-muted-foreground"
      >
        {{ t('reader.loadingNotes', 'Loading notes…') }}
      </p>
      <div
        v-else-if="filteredMarks.length === 0"
        class="flex flex-1 flex-col items-center justify-center gap-1 px-3 py-6 text-center"
      >
        <p class="text-sm text-muted-foreground">
          {{ emptyMessage }}
        </p>
        <p v-if="isTrulyEmpty" class="text-xs text-muted-foreground/80">
          {{ t('reader.notesListEmptyHint', 'Highlights are just excerpts. Writing in your own words makes them easier to understand and remember.') }}
        </p>
      </div>
      <DynamicScroller
        v-else
        ref="scrollerRef"
        class="note-list-panel__scroller min-h-0 flex-1"
        :class="Theme.customScrollerClassName"
        :items="scrollerRows"
        :min-item-size="ITEM_MIN_SIZE"
        :buffer="SCROLL_BUFFER"
        :emit-update="true"
        :skip-hover="true"
        key-field="id"
        @update="syncStickyTitle"
      >
        <template #before>
          <div class="h-1" />
        </template>
        <template #default="{ item, index, active }">
          <DynamicScrollerItem
            :item="item"
            :active="active"
            :data-index="index"
            :size-dependencies="markRowSizeDependencies(item)"
            class="note-list-panel__scroller-item"
          >
            <h3 v-if="item.type === 'header'" class="bg-card px-3 py-1.5 text-xs font-normal text-muted-foreground">
              {{ item.title }}
            </h3>
            <NoteListItem
              v-else
              :mark="item.mark"
              :reader="reader"
              :get-marker="getMarker"
              :hide-divider="item.hideDivider"
              @deleted="loadMarks"
              @resized="bumpItemSize(item.mark.markId)"
              @open-notes="(mode) => emit('openNotes', item.mark, mode)"
              @share="(request) => emit('share', request)"
            />
          </DynamicScrollerItem>
        </template>
        <template #after>
          <div class="h-1" />
        </template>
      </DynamicScroller>
    </div>
  </div>
</template>

<style scoped>
.note-list-panel__scroller {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
}

.note-list-panel__scroller :deep(.vue-recycle-scroller__item-wrapper) {
  box-sizing: border-box;
}

.note-list-panel__scroller :deep(.vue-recycle-scroller__item-view) {
  box-sizing: border-box;
  width: 100%;
}

.note-list-panel__scroller :deep(.vue-recycle-scroller__item-view:has([data-menu-open='true'])) {
  z-index: 40;
  overflow: visible;
}

.note-list-panel__scroller:has([data-menu-open='true']) :deep(.vue-recycle-scroller__item-wrapper) {
  overflow: visible;
}

.note-list-panel__scroller-item {
  display: block;
  width: 100%;
  box-sizing: border-box;
}
</style>
