<script setup lang="ts">
import { getHostContext, hasHostContext } from '@/hostContext'
import { EventNames, Theme, type Reader } from '@foxycape/core/kernal'
import { ArrowUpDown, ListChecks, Search } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { popFromTriggerClass, useDismissOnOutside, useHistoryLayer, useReaderOverlayMenu } from '@/composables'
import { useLocale } from '@/i18n'
import { mapExplainItem } from '@/export/mapAnnotationItems'
import { selectedCaptureGroups, useAnnotationListCapture } from './useAnnotationListCapture'
import { useAnnotationExportActions } from './useAnnotationExportActions'
import { useAnnotationSelection } from './useAnnotationSelection'
import { useSettingsStore } from '@/stores'
import {
  explainMarkMatchesKeyword,
  type ExplainMark,
} from '@/fulltext-translate/unstuck/explainMark'
import { deleteExplainMarks, listExplainMarks } from '@/fulltext-translate/unstuck/explainStore'
import { getSimpleId } from '@/reader-api/getSimpleId'
import AnnotationDeleteDialog from './AnnotationDeleteDialog.vue'
import AnnotationExportCapsule from './AnnotationExportCapsule.vue'
import AnnotationListCapture from './AnnotationListCapture.vue'
import AnnotationExportDialog from './AnnotationExportDialog.vue'
import AnnotationSelectHeader from './AnnotationSelectHeader.vue'
import AnnotationSelectRow from './AnnotationSelectRow.vue'
import type { AnnotationShareRequest } from './annotationShare'
import type { AiTranslatorContextDeps } from '@/services/translator'
import ExplainListItem from './ExplainListItem.vue'
import MarkListSearchBar from './MarkListSearchBar.vue'
import { hasNavInfo, navGroupKey, navGroupTitle, type MarkSortMode } from './markListGroup'

type SortOption = {
  mode: MarkSortMode
  label: string
}

type ExplainGroup = {
  key: string
  title: string
  items: ExplainMark[]
}

const props = defineProps<{
  translatorDeps: AiTranslatorContextDeps
  reader: Reader | null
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
      }
    : undefined
const unstuckPorts = () =>
  hasHostContext()
    ? { storage: getHostContext().storage, owner: getHostContext().owner }
    : undefined
const keyword = ref('')
const marks = ref<ExplainMark[]>([])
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

const listRoot = ref<HTMLElement | null>(null)
const captureHost = ref<{ element: HTMLElement | null } | null>(null)
const listCapture = useAnnotationListCapture(listRoot, () => captureHost.value)
const captureSelectedList = listCapture.capture
const stickyTitle = ref('')
let loadSeq = 0

const simpleId = computed(() => (props.reader ? getSimpleId(props.reader) : ''))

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
  marks.value.filter((item) => explainMarkMatchesKeyword(item, keyword.value)),
)

const visibleIds = computed(() => filteredMarks.value.map((item) => item.markId))
const allIds = computed(() => marks.value.map((item) => item.markId))
const selection = useAnnotationSelection(visibleIds, allIds)
selection.stopWhenInactive(() => props.active)
const settings = useSettingsStore()
const exportActions = useAnnotationExportActions({
  reader: () => props.reader,
  ports: annotationPorts(),
  kind: 'explain',
  exportOptions: () => ({
    includeIcon: settings.reader.exportAnnotationIcon,
    includeTime: settings.reader.exportAnnotationTime,
    includeLocation: settings.reader.exportAnnotationLocation,
  }),
  onDone: () => selection.cancel(),
  loadItems: async (ids) => {
    const selected = new Set(ids)
    return marks.value
      .filter((item) => selected.has(item.markId))
      .map((item) => mapExplainItem(item, () => ''))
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
  if (ids.length === 0 || deleteBusy.value) {
    return
  }
  deleteBusy.value = true
  try {
    await deleteExplainMarks(unstuckPorts(), ids, props.reader ?? undefined)
    deleteOpen.value = false
    selection.cancel()
    await loadMarks()
  } finally {
    deleteBusy.value = false
  }
}

const sortMarks = (items: ExplainMark[], mode: MarkSortMode) =>
  [...items].sort((left, right) => {
    if (mode === 'updateDesc' || mode === 'updateAsc') {
      const direction = mode === 'updateDesc' ? -1 : 1
      const leftTime = left.updatedAt ?? 0
      const rightTime = right.updatedAt ?? 0
      if (leftTime !== rightTime) {
        return (leftTime - rightTime) * direction
      }
    }
    const leftPage = left.pageNumber ?? Number.POSITIVE_INFINITY
    const rightPage = right.pageNumber ?? Number.POSITIVE_INFINITY
    if (leftPage !== rightPage) {
      return leftPage - rightPage
    }
    return (left.createdAt ?? 0) - (right.createdAt ?? 0)
  })

const groupExplainMarks = (items: ExplainMark[]): ExplainGroup[] => {
  if (items.length === 0) {
    return []
  }
  if (!items.some(hasNavInfo)) {
    return [{ key: '', title: '', items: sortMarks(items, sortMode.value) }]
  }
  const buckets = new Map<string, ExplainMark[]>()
  for (const item of items) {
    const key = navGroupKey(item)
    const list = buckets.get(key)
    if (list) {
      list.push(item)
    } else {
      buckets.set(key, [item])
    }
  }
  const groups: ExplainGroup[] = []
  let ungrouped: ExplainGroup | undefined
  const ungroupedTitle = t('reader.marksUngrouped', 'Ungrouped')
  for (const [key, bucket] of buckets) {
    const group: ExplainGroup = {
      key,
      title: key ? navGroupTitle(bucket, ungroupedTitle) : ungroupedTitle,
      items: sortMarks(bucket, sortMode.value),
    }
    if (!key) {
      ungrouped = group
      continue
    }
    groups.push(group)
  }
  groups.sort((left, right) => {
    const leftPage = Math.min(
      ...left.items.map((item) => item.pageNumber ?? Number.POSITIVE_INFINITY),
    )
    const rightPage = Math.min(
      ...right.items.map((item) => item.pageNumber ?? Number.POSITIVE_INFINITY),
    )
    return leftPage - rightPage
  })
  if (ungrouped) {
    groups.push(ungrouped)
  }
  return groups
}

const grouped = computed(() => groupExplainMarks(filteredMarks.value))

const captureGroups = computed(() =>
  selectedCaptureGroups(groupExplainMarks(marks.value), selection.selectedIds.value),
)

const isFilterEmpty = computed(() => Boolean(keyword.value.trim()))
const isTrulyEmpty = computed(() => marks.value.length === 0 && !isFilterEmpty.value)
const emptyMessage = computed(() => {
  if (isFilterEmpty.value) {
    return t('reader.explainsFilterEmpty', 'No explanations match the filters')
  }
  return t('reader.explainsEmpty', 'No explanations')
})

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

const syncStickyTitle = () => {
  const scroller = listRoot.value
  if (!scroller || grouped.value.length === 0) {
    stickyTitle.value = ''
    return
  }
  const headers = Array.from(scroller.querySelectorAll<HTMLElement>('[data-explain-group]'))
  const top = scroller.getBoundingClientRect().top
  let current = ''
  for (const header of headers) {
    if (header.getBoundingClientRect().top <= top + 1) {
      current = header.dataset.explainGroup ?? ''
    }
  }
  stickyTitle.value = current
}

const loadMarks = async () => {
  const seq = ++loadSeq
  const id = simpleId.value
  if (!id) {
    marks.value = []
    loading.value = false
    return
  }
  if (marks.value.length === 0) {
    loading.value = true
  }
  const nextMarks = await listExplainMarks(unstuckPorts(), id)
  if (seq !== loadSeq) {
    return
  }
  marks.value = nextMarks
  loading.value = false
  await nextTick()
  syncStickyTitle()
}

const onDataChange = (payload: { dataType?: string }) => {
  if (payload?.dataType !== 'explain') {
    return
  }
  void loadMarks()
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

watch(
  () => props.reader,
  (reader, previous) => {
    previous?.events.off(EventNames.DataChange, onDataChange)
    reader?.events.on(EventNames.DataChange, onDataChange)
    void loadMarks()
  },
  { immediate: true },
)

watch(simpleId, () => {
  void loadMarks()
})

onBeforeUnmount(() => {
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
        :placeholder="t('reader.searchExplainsHint', 'Filter {count} explanations', { count: marks.length })"
        :search-label="t('reader.searchExplains', 'Filter explanations')"
        @cancel="closeSearch"
        @share="beginSelect"
        :selecting="selection.selecting.value"
      />
      <template v-else>
        <span
          class="min-w-0 tabular-nums text-xs text-muted-foreground ms-2"
          :aria-label="t('reader.marksTabExplain', 'Explanations')"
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
            :title="t('reader.searchExplains', 'Filter explanations')"
            :aria-label="t('reader.searchExplains', 'Filter explanations')"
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
                  class="rounded-sm px-2 py-1.5 text-start text-sm font-normal hover:bg-accent"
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
      class="relative flex min-h-0 flex-1 flex-col overflow-y-auto"
      :class="Theme.customScrollerClassName"
      @scroll.passive="syncStickyTitle"
    >
      <h3
        v-if="stickyTitle"
        class="pointer-events-none absolute inset-x-0 top-0 z-[2] bg-card px-3 py-1.5 text-xs font-normal text-muted-foreground"
      >
        {{ stickyTitle }}
      </h3>
      <p
        v-if="loading"
        class="flex flex-1 items-center justify-center px-3 py-6 text-center text-sm text-muted-foreground"
      >
        {{ t('reader.loadingExplains', 'Loading explanations…') }}
      </p>
      <div
        v-else-if="filteredMarks.length === 0"
        class="flex flex-1 flex-col items-center justify-center gap-1 px-3 py-6 text-center"
      >
        <p class="text-sm text-muted-foreground">
          {{ emptyMessage }}
        </p>
        <p v-if="isTrulyEmpty" class="text-xs text-muted-foreground/80">
          {{ t('reader.explainsEmptyHint', 'All explanations in this document will appear here') }}
        </p>
      </div>
      <div v-else :class="selection.selecting.value ? 'pb-20' : 'pb-1'">
        <template v-for="group in grouped" :key="group.key || '__ungrouped__'">
          <h3
            v-if="group.title"
            class="bg-card px-3 py-1.5 text-xs font-normal text-muted-foreground"
            :data-explain-group="group.title"
          >
            {{ group.title }}
          </h3>
          <AnnotationSelectRow
            v-for="(item, index) in group.items"
            :key="item.markId"
            :selecting="selection.selecting.value"
            :selected="selection.isSelected(item.markId)"
            @toggle="selection.toggle(item.markId)"
          >
            <ExplainListItem
              :translator-deps="translatorDeps"
              :mark="item"
              :reader="props.reader"
              :hide-divider="index === group.items.length - 1"
              :selecting="selection.selecting.value"
              @deleted="loadMarks"
              @navigated="emit('navigated')"
              @share="(request) => emit('share', request)"
            />
          </AnnotationSelectRow>
        </template>
      </div>
    </div>
    <AnnotationListCapture
      v-if="listCapture.capturing.value"
      ref="captureHost"
      :width="listCapture.width.value"
      :background="listCapture.background.value"
    >
      <template v-for="group in captureGroups" :key="group.key || '__ungrouped__'">
        <h3
          v-if="group.title"
          class="bg-card px-3 py-1.5 text-xs font-normal text-muted-foreground"
        >
          {{ group.title }}
        </h3>
        <ExplainListItem
          :translator-deps="translatorDeps"
          v-for="(item, index) in group.items"
          :key="item.markId"
          :mark="item"
          :reader="props.reader"
          :hide-divider="index === group.items.length - 1"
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
