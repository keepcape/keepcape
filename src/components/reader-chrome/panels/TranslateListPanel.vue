<script setup lang="ts">
import { getHostContext, hasHostContext } from '@/hostContext'
import { EventNames, Theme, type Reader } from '@foxycape/core/kernal'
import type { Mark } from '@/services/mark/Mark'
import { ArrowUpDown, ListChecks, Search } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { DynamicScroller, DynamicScrollerItem } from 'vue-virtual-scroller'
import 'vue-virtual-scroller/index.css'
import { Button } from '@/components/ui/button'
import { popFromTriggerClass, useDismissOnOutside, useHistoryLayer, useReaderOverlayMenu } from '@/composables'
import { useLocale } from '@/i18n'
import { mapTranslateItem } from '@/export/mapAnnotationItems'
import { selectedMarkCaptureRows, useAnnotationListCapture } from './useAnnotationListCapture'
import { useAnnotationExportActions } from './useAnnotationExportActions'
import { useAnnotationSelection } from './useAnnotationSelection'
import { useSettingsStore } from '@/stores'
import type { ITranslateMarker } from '@/services/translator/ITranslateMarker'
import {
  translateMarkMatchesKeyword,
  type TranslateMark,
} from '@/services/translator'
import AnnotationDeleteDialog from './AnnotationDeleteDialog.vue'
import AnnotationExportCapsule from './AnnotationExportCapsule.vue'
import AnnotationListCapture from './AnnotationListCapture.vue'
import AnnotationExportDialog from './AnnotationExportDialog.vue'
import AnnotationSelectHeader from './AnnotationSelectHeader.vue'
import AnnotationSelectRow from './AnnotationSelectRow.vue'
import type { AnnotationShareRequest } from './annotationShare'
import TranslateListItem from './TranslateListItem.vue'
import MarkListSearchBar from './MarkListSearchBar.vue'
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
  active?: boolean
}>()

const { t } = useLocale()
const annotationPorts = () =>
  hasHostContext()
    ? {
        device: getHostContext().device,
        appWindow: getHostContext().appWindow,
        fileVisitor: getHostContext().fileVisitor,
        clipboard: getHostContext().clipboard,
        saveImage: getHostContext().services.saveImage,
        globalWorker: getHostContext().globalWorker,
      }
    : undefined
const keyword = ref('')
const marks = ref<TranslateMark[]>([])
const loading = ref(true)
const sortMode = ref<MarkSortMode>('progress')
const searchOpen = ref(false)
const sortMenuOpen = ref(false)
const sortMenuRoot = ref<HTMLElement | null>(null)
const {
  menuEl: sortMenuEl,
  menuStyle: sortMenuStyle,
  menuAbove: sortMenuAbove,
  rootEl: sortRootEl,
  triggerDir: sortTriggerDir,
  syncMenuPosition: syncSortMenuPosition,
} = useReaderOverlayMenu(sortMenuRoot)

const emit = defineEmits<{
  navigated: []
  share: [request: AnnotationShareRequest]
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

const visibleIds = computed(() => filteredMarks.value.map((item) => item.markId))
const allIds = computed(() => marks.value.map((item) => item.markId))
const selection = useAnnotationSelection(visibleIds, allIds)
selection.stopWhenInactive(() => props.active)
const settings = useSettingsStore()
const exportActions = useAnnotationExportActions({
  reader: () => props.reader,
  ports: annotationPorts(),
  kind: 'translate',
  exportOptions: () => ({
    includeIcon: settings.reader.exportAnnotationIcon,
    includeTime: settings.reader.exportAnnotationTime,
    includeLocation: settings.reader.exportAnnotationLocation,
  }),
  onDone: () => selection.cancel(),
  loadItems: async (ids) => {
    const selected = new Set(ids)
    return marks.value.filter((item) => selected.has(item.markId)).map(mapTranslateItem)
  },
})

const beginSelect = () => {
  sortMenuOpen.value = false
  if (selection.selecting.value) {
    selection.cancel()
    return
  }
  selection.start()
}

const exportOpen = exportActions.exportOpen
const exportBusy = exportActions.busy
const imageBusy = exportActions.imageBusy

const shareSelected = () => {
  if (selection.selectedCount.value === 0) {
    return
  }
  void exportActions.share(captureSelectedList)
}

const saveImageSelected = () => {
  if (selection.selectedCount.value === 0) {
    return
  }
  void exportActions.saveImage(captureSelectedList)
}

const copySelected = () => {
  void exportActions.copyMarkdown(selection.selectedIds.value)
}

const copyTextSelected = () => {
  void exportActions.copyPlainText(selection.selectedIds.value)
}

const openExport = () => {
  exportOpen.value = true
}

const confirmExport = () => {
  void exportActions.confirmExport(selection.selectedIds.value)
}

const deleteOpen = ref(false)
const deleteBusy = ref(false)

const openDelete = () => {
  if (selection.selectedCount.value === 0) {
    return
  }
  deleteOpen.value = true
}

const confirmDelete = async () => {
  const ids = [...selection.selectedIds.value]
  const marker = getTranslateMarker()
  if (!marker || ids.length === 0 || deleteBusy.value) {
    return
  }
  deleteBusy.value = true
  try {
    await marker.deleteMarks(ids)
    deleteOpen.value = false
    selection.cancel()
    await loadMarks()
  } finally {
    deleteBusy.value = false
  }
}

const getTranslateRowId = (row: MarkListRow) => {
  if (row.type !== 'mark') {
    return row.id
  }
  const results = (row.mark as TranslateMark).results ?? []
  return `${row.id}:${results.map((item) => item.id).join(',')}`
}

const rowsOf = (items: TranslateMark[]) =>
  flattenMarkGroups(groupAndSortMarks(
    items,
    sortMode.value,
    t('reader.marksUngrouped', 'Ungrouped'),
  )).map((row) => (row.type === 'mark' ? { ...row, id: getTranslateRowId(row) } : row))

const scrollerRows = computed(() => rowsOf(filteredMarks.value))
const captureRows = computed(() =>
  selectedMarkCaptureRows(rowsOf(marks.value), selection.selectedIds.value),
)
const stickyTitle = ref('')
const listRoot = ref<HTMLElement | null>(null)
const captureHost = ref<{ element: HTMLElement | null } | null>(null)
const listCapture = useAnnotationListCapture(listRoot, () => captureHost.value)
const captureSelectedList = listCapture.capture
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
  if (!searchOpen.value) {
    return
  }
  searchOpen.value = false
  keyword.value = ''
}

const toggleSearch = () => {
  searchOpen.value = !searchOpen.value
  if (searchOpen.value) {
    closeSortMenu()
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
useHistoryLayer(selection.selecting, () => {
  selection.cancel()
})

useDismissOnOutside({
  isOpen: sortMenuOpen,
  getRoots: () => [sortMenuRoot.value, sortMenuEl.value],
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
  <div class="relative flex h-full min-h-0 flex-col">
    <header
      v-if="marks.length > 0"
      class="mx-3 mt-1.5 mb-1 flex h-8 shrink-0 items-center text-sm"
      :class="{ 'justify-between gap-2 rounded-md bg-muted/40 px-2': !searchOpen }"
    >
      <MarkListSearchBar
        v-if="searchOpen"
        v-model="keyword"
        :count="filteredMarks.length"
        :placeholder="t('reader.searchTranslatesHint', 'Filter {count} translations', { count: marks.length })"
        :search-label="t('reader.searchTranslates', 'Filter translations')"
        @cancel="closeSearch"
        @share="beginSelect"
        :selecting="selection.selecting.value"
      />
      <template v-else>
        <span
          class="min-w-0 tabular-nums text-xs text-muted-foreground ms-2"
          :aria-label="t('reader.marksTabTranslate', 'Translates')"
        >
          {{ filteredMarks.length }}
        </span>
        <div class="flex shrink-0 items-center gap-1 text-muted-foreground">
          <Button
            size="icon-sm"
            :variant="selection.selecting.value ? 'secondary' : 'ghost'"
            type="button"
            class="size-8 text-muted-foreground"
            :title="t('reader.annotationSelect', 'Select')"
            :aria-label="t('reader.annotationSelect', 'Select')"
            :aria-pressed="selection.selecting.value"
            @click="beginSelect"
          >
            <ListChecks class="size-3.5" />
          </Button>
          <Button
            size="icon-sm"
            :variant="keyword.trim() ? 'secondary' : 'ghost'"
            type="button"
            class="size-8 text-muted-foreground"
            :title="t('reader.searchTranslates', 'Filter translations')"
            :aria-label="t('reader.searchTranslates', 'Filter translations')"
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
      </template>
    </header>
    <div
      v-if="selection.selecting.value && marks.length > 0"
      class="mx-3 mb-1 flex h-8 shrink-0 items-center rounded-md bg-muted/40 px-2"
    >
      <AnnotationSelectHeader
        :count="selection.selectedCount.value"
        :all-selected="selection.allSelected.value"
        @cancel="selection.cancel()"
        @select-all="selection.selectAll(visibleIds)"
      />
    </div>
    <div
      ref="listRoot"
      class="relative flex min-h-0 flex-1 flex-col"
      @scroll.passive.capture="syncStickyTitle"
    >
      <h3
        v-if="stickyTitle"
        class="pointer-events-none absolute inset-x-0 top-0 z-[2] bg-card px-3 py-1.5 text-xs font-normal text-muted-foreground me-[var(--scrollbar-size,10px)]"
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
            <AnnotationSelectRow
              v-else
              :selecting="selection.selecting.value"
              :selected="selection.isSelected(asTranslateMark(item.mark).markId)"
              @toggle="selection.toggle(asTranslateMark(item.mark).markId)"
            >
              <TranslateListItem
                :mark="asTranslateMark(item.mark)"
                :get-translate-marker="getTranslateMarker"
                :hide-divider="item.hideDivider"
                :selecting="selection.selecting.value"
                @deleted="loadMarks"
                @navigated="emit('navigated')"
                @resized="bumpItemSize(asTranslateMark(item.mark).markId)"
                @share="(request) => emit('share', request)"
              />
            </AnnotationSelectRow>
          </DynamicScrollerItem>
        </template>
        <template #after>
          <div :class="selection.selecting.value ? 'h-20' : 'h-1'" />
        </template>
      </DynamicScroller>
    </div>
    <AnnotationListCapture
      v-if="listCapture.capturing.value"
      ref="captureHost"
      :width="listCapture.width.value"
      :background="listCapture.background.value"
    >
      <template v-for="row in captureRows" :key="row.id">
        <h3
          v-if="row.type === 'header'"
          class="bg-card px-3 py-1.5 text-xs font-normal text-muted-foreground"
        >
          {{ row.title }}
        </h3>
        <TranslateListItem
          v-else
          :mark="asTranslateMark(row.mark)"
          :get-translate-marker="getTranslateMarker"
          :hide-divider="row.hideDivider"
        />
      </template>
    </AnnotationListCapture>
    <AnnotationExportCapsule
      v-if="selection.selecting.value"
      :count="selection.selectedCount.value"
      :busy="exportBusy || deleteBusy"
      :image-busy="imageBusy"
      @share="shareSelected"
      @save-image="saveImageSelected"
      @copy-text="copyTextSelected"
      @export="openExport"
      @delete="openDelete"
    />
    <AnnotationExportDialog
      v-model:open="exportOpen"
      :busy="exportBusy"
      @copy="copySelected"
      @confirm="confirmExport"
    />
    <AnnotationDeleteDialog
      v-model:open="deleteOpen"
      :count="selection.selectedCount.value"
      :busy="deleteBusy"
      @confirm="confirmDelete"
    />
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
