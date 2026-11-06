<script setup lang="ts">
import { EventNames, Theme, type Reader } from '@foxycape/core/kernal'
import type { Mark } from '@/mark/Mark'
import { ArrowUpDown, Search } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { DynamicScroller, DynamicScrollerItem } from 'vue-virtual-scroller'
import 'vue-virtual-scroller/index.css'
import { Button } from '@/components/ui/button'
import { popFromTriggerClass, useDismissOnOutside, useHistoryLayer, useReaderOverlayMenu } from '@/composables'
import { useLocale } from '@/i18n'
import type { ITranslateMarker } from '@/mediaTypes/translate/ITranslateMarker'
import {
  translateMarkMatchesKeyword,
  type TranslateMark,
} from '@/services/translator'
import TranslateListItem from './TranslateListItem.vue'
import {
  flattenMarkGroups,
  groupAndSortMarks,
  type MarkListRow,
  type MarkSortMode,
} from './markListGroup'

type SortOption = {
  mode: MarkSortMode
  label: string
}

const props = defineProps<{
  reader: Reader | null
  translateMarker?: ITranslateMarker | null
}>()

const { t } = useLocale()
const keyword = ref('')
const marks = ref<TranslateMark[]>([])
const loading = ref(true)
const sortMode = ref<MarkSortMode>('progress')
const searchOpen = ref(false)
const sortMenuOpen = ref(false)
const searchInputEl = ref<HTMLInputElement | null>(null)
const sortMenuRoot = ref<HTMLElement | null>(null)
const searchMenuRoot = ref<HTMLElement | null>(null)
const {
  menuEl: sortMenuEl,
  menuStyle: sortMenuStyle,
  menuAbove: sortMenuAbove,
  rootEl: sortRootEl,
  triggerDir: sortTriggerDir,
  syncMenuPosition: syncSortMenuPosition,
} = useReaderOverlayMenu(sortMenuRoot)
const {
  menuEl: searchMenuEl,
  menuStyle: searchMenuStyle,
  menuAbove: searchMenuAbove,
  rootEl: searchRootEl,
  triggerDir: searchTriggerDir,
  syncMenuPosition: syncSearchMenuPosition,
} = useReaderOverlayMenu(searchMenuRoot)

const emit = defineEmits<{
  navigated: []
}>()

const ITEM_MIN_SIZE = 72
const SCROLL_BUFFER = 400
const SCROLL_TO_MARK_TOP_GAP = 30

const getTranslateMarker = () => props.translateMarker ?? undefined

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

const filteredMarks = computed(() =>
  marks.value.filter((item) => translateMarkMatchesKeyword(item, keyword.value)),
)

const grouped = computed(() =>
  groupAndSortMarks(
    filteredMarks.value,
    sortMode.value,
    t('reader.marksUngrouped', 'Ungrouped'),
  ),
)

const getTranslateRowId = (row: MarkListRow) => {
  if (row.type !== 'mark') {
    return row.id
  }
  const results = (row.mark as TranslateMark).results ?? []
  return `${row.id}:${results.map((item) => item.id).join(',')}`
}

const scrollerRows = computed(() =>
  flattenMarkGroups(grouped.value).map((row) =>
    row.type === 'mark' ? { ...row, id: getTranslateRowId(row) } : row,
  ),
)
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

const isTrulyEmpty = computed(() => marks.value.length === 0 && !isFilterEmpty.value)

const emptyMessage = computed(() => {
  if (isFilterEmpty.value) {
    return t('reader.translatesFilterEmpty', 'No translations match the filters')
  }
  return t('reader.translatesEmpty', 'No translations')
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
  const current = getTranslateMarker()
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
  items?: TranslateMark[]
}) => {
  if (payload?.dataType !== 'translate') {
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
    await syncSearchMenuPosition({ maxHeight: 56 })
    searchInputEl.value?.focus()
  }
}

const toggleSortMenu = async () => {
  closeSearch()
  sortMenuOpen.value = !sortMenuOpen.value
  if (sortMenuOpen.value) {
    await syncSortMenuPosition({ maxHeight: 180 })
  }
}

const applySort = (mode: MarkSortMode) => {
  sortMode.value = mode
  closeSortMenu()
}

const isSortActive = (option: SortOption) => sortMode.value === option.mode

const asTranslateMark = (mark: Mark) => mark as TranslateMark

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
  const translate = asTranslateMark(item.mark)
  return [
    translate.text,
    (translate.results ?? []).length,
    ...(translate.results ?? []).map((record) => `${record.id}:${record.translatedText}`),
    sizeRevisionByMarkId.value[translate.markId] ?? 0,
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
useHistoryLayer(searchOpen, closeSearch)

useDismissOnOutside({
  isOpen: sortMenuOpen,
  getRoots: () => [sortMenuRoot.value, sortMenuEl.value],
  onDismiss: closeSortMenu,
})

useDismissOnOutside({
  isOpen: searchOpen,
  getRoots: () => [searchMenuRoot.value, searchMenuEl.value],
  onDismiss: closeSearch,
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
  () => props.translateMarker,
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
      v-if="marks.length > 0"
      class="mx-3 mt-1.5 mb-1 flex h-8 shrink-0 items-center justify-between gap-2 rounded-md bg-muted/40 px-2 text-sm"
    >
      <span
        class="min-w-0 tabular-nums text-sm text-muted-foreground ms-2"
        :aria-label="t('reader.marksTabTranslate', 'Translates')"
      >
        {{ filteredMarks.length }}
      </span>
      <div class="flex shrink-0 items-center gap-1 text-muted-foreground">
        <div ref="searchMenuRoot" class="relative">
          <Button
            size="icon-sm"
            :variant="searchOpen || Boolean(keyword.trim()) ? 'secondary' : 'ghost'"
            type="button"
            class="size-7 text-muted-foreground"
            :title="t('reader.searchTranslates', 'Filter translations')"
            :aria-label="t('reader.searchTranslates', 'Filter translations')"
            :aria-expanded="searchOpen"
            @click="toggleSearch"
          >
            <Search class="size-3.5" :class="keyword.trim() ? 'text-primary' : ''" />
          </Button>
          <Teleport
            v-if="searchRootEl"
            :to="searchRootEl"
          >
            <Transition name="pop-scale">
            <div
              v-if="searchOpen"
              ref="searchMenuEl"
              :class="popFromTriggerClass(searchMenuAbove)"
              class="z-20 w-56 overflow-hidden rounded-md border bg-popover shadow-md"
              data-reader-overlay
              :dir="searchTriggerDir"
              :style="searchMenuStyle"
            >
              <div class="flex items-center gap-1 px-2 py-1.5">
                <Search class="size-4 shrink-0 text-muted-foreground" />
                <input
                  ref="searchInputEl"
                  v-model="keyword"
                  type="search"
                  spellcheck="false"
                  class="h-8 min-w-0 flex-1 appearance-none bg-transparent text-sm outline-none"
                  :placeholder="t('reader.searchTranslatesHint', 'Filter {count} translations', { count: marks.length })"
                  :aria-label="t('reader.searchTranslates', 'Filter translations')"
                >
              </div>
            </div>
            </Transition>
          </Teleport>
        </div>
        <div ref="sortMenuRoot" class="relative">
          <Button
            size="icon-sm"
            :variant="sortMenuOpen ? 'secondary' : 'ghost'"
            type="button"
            class="size-7 text-muted-foreground"
            :title="t('reader.sortMarks', 'Sort')"
            :aria-label="t('reader.sortMarks', 'Sort')"
            :aria-expanded="sortMenuOpen"
            @click="toggleSortMenu"
          >
            <ArrowUpDown class="size-3.5" />
          </Button>
          <Teleport
            v-if="sortRootEl"
            :to="sortRootEl"
          >
            <Transition name="pop-scale">
            <div
              v-if="sortMenuOpen"
              ref="sortMenuEl"
              :class="popFromTriggerClass(sortMenuAbove)"
              class="z-20 flex min-w-32 flex-col rounded-md border bg-popover px-2.5 py-3.5 gap-1.5 shadow-md"
              data-reader-overlay
              :dir="sortTriggerDir"
              :style="sortMenuStyle"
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
          </Teleport>
        </div>
      </div>
    </header>
    <div
      ref="listRoot"
      class="relative flex min-h-0 flex-1 flex-col"
      @scroll.passive.capture="syncStickyTitle"
    >
      <h3
        v-if="stickyTitle"
        class="pointer-events-none absolute inset-x-0 top-0 z-[2] bg-card px-3 py-1.5 text-xs font-normal text-muted-foreground me-4"
      >
        {{ stickyTitle }}
      </h3>
      <p
        v-if="!translateMarker"
        class="flex flex-1 items-center justify-center px-3 py-6 text-center text-sm text-muted-foreground"
      >
        {{ t('reader.translatesUnavailable', 'Translations are not available for this format') }}
      </p>
      <p
        v-else-if="loading"
        class="flex flex-1 items-center justify-center px-3 py-6 text-center text-sm text-muted-foreground"
      >
        {{ t('reader.loadingTranslates', 'Loading translations…') }}
      </p>
      <div
        v-else-if="filteredMarks.length === 0"
        class="flex flex-1 flex-col items-center justify-center gap-1 px-3 py-6 text-center"
      >
        <p class="text-sm text-muted-foreground">
          {{ emptyMessage }}
        </p>
        <p v-if="isTrulyEmpty" class="text-xs text-muted-foreground/80">
          {{ t('reader.translatesEmptyHint', 'All translations in this document will appear here') }}
        </p>
      </div>
      <DynamicScroller
        v-else
        ref="scrollerRef"
        class="translate-list-panel__scroller min-h-0 flex-1"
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
            class="translate-list-panel__scroller-item"
          >
            <h3
              v-if="item.type === 'header'"
              class="bg-card px-3 py-1.5 text-xs font-normal text-muted-foreground"
            >
              {{ item.title }}
            </h3>
            <TranslateListItem
              v-else
              :mark="asTranslateMark(item.mark)"
              :get-translate-marker="getTranslateMarker"
              :hide-divider="item.hideDivider"
              @deleted="loadMarks"
              @navigated="emit('navigated')"
              @resized="bumpItemSize(asTranslateMark(item.mark).markId)"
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
.translate-list-panel__scroller {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
}

.translate-list-panel__scroller :deep(.vue-recycle-scroller__item-wrapper) {
  box-sizing: border-box;
}

.translate-list-panel__scroller :deep(.vue-recycle-scroller__item-view) {
  box-sizing: border-box;
  width: 100%;
}

.translate-list-panel__scroller :deep(.vue-recycle-scroller__item-view:has([data-menu-open='true'])) {
  z-index: 40;
  overflow: visible;
}

.translate-list-panel__scroller:has([data-menu-open='true']) :deep(.vue-recycle-scroller__item-wrapper) {
  overflow: visible;
}

.translate-list-panel__scroller-item {
  display: block;
  width: 100%;
  box-sizing: border-box;
}
</style>
