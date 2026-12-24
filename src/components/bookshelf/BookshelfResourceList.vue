<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { RecycleScroller } from 'vue-virtual-scroller'
import 'vue-virtual-scroller/index.css'
import { useLocale } from '@/i18n'
import { SMALL_SCROLLBAR_CLASS } from '@/styles/thinScrollbar.ts'
import BookshelfAddControls from './BookshelfAddControls.vue'
import BookshelfEmptyState from './BookshelfEmptyState.vue'
import BookshelfLoadingHint from './BookshelfLoadingHint.vue'
import { NARROW_TOOLBAR_MAX_WIDTH } from '@/bookshelf/bookshelfLayout'
import type { ImportScrollerRow } from '@/bookshelf/importGroups'
import { stickyImportGroup } from '@/bookshelf/importGroups'
import type { SegmentSummaryGeneratorContextDeps } from '@/ai/summary/useSegmentSummaryGenerator'
import ResourceItem from './ResourceItem.vue'
import type { BookshelfItem, ResourceItemMenuAnchor } from '@/bookshelf/types'
import { ALL_FOLDER_ID, resourceKey } from '@/bookshelf/types'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { useBookshelfViewport, type BookshelfListSource } from '@/components/bookshelf/useBookshelfViewport'

const SCROLL_BUFFER = 200

const props = withDefaults(
  defineProps<{
    summaryDeps: SegmentSummaryGeneratorContextDeps
    source?: BookshelfListSource
    openMenuKey?: string
    hasContinueReading?: boolean
    hookSpotlightId?: string
    pageWidth?: number
  }>(),
  {
    source: 'active',
    openMenuKey: '',
    hasContinueReading: false,
    hookSpotlightId: '',
    pageWidth: 0,
  },
)

const emit = defineEmits<{
  actions: [resource: BookshelfItem, origin?: ResourceItemMenuAnchor]
  detail: [resource: BookshelfItem]
  hook: [resource: BookshelfItem]
  open: [resource: BookshelfItem]
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const isHookSpotlight = (resource: BookshelfItem) => {
  const spotlightId = props.hookSpotlightId.trim()
  return spotlightId !== '' && resource.simpleId?.trim() === spotlightId
}
const {
  viewportRef,
  scrollerRef,
  gridLayout,
  listColumnCount,
  isListMode,
  hasItems,
  scrollerRows,
  listRows,
  listItemSize,
  listRowGap,
  groupedRows,
} = useBookshelfViewport(props.source)

const isGrouped = computed(() => props.source === 'imported')
const stickyScrollTop = ref(0)
const stickyLeading = ref(0)
const readStickyScroll = () => {
  const scroller = viewportRef.value?.querySelector<HTMLElement>('.vue-recycle-scroller')
  if (!scroller) {
    stickyScrollTop.value = 0
    return
  }
  stickyScrollTop.value = scroller.scrollTop
  const slot = scroller.querySelector<HTMLElement>('.vue-recycle-scroller__slot')
  stickyLeading.value = slot?.offsetHeight ?? 0
}
const onViewportScroll = (event: Event) => {
  if (!isGrouped.value) {
    return
  }
  const target = event.target
  if (!(target instanceof HTMLElement) || !target.classList.contains('vue-recycle-scroller')) {
    return
  }
  stickyScrollTop.value = target.scrollTop
  if (stickyLeading.value <= 0) {
    const slot = target.querySelector<HTMLElement>('.vue-recycle-scroller__slot')
    stickyLeading.value = slot?.offsetHeight ?? 0
  }
}
const stickyGroup = computed(() =>
  isGrouped.value
    ? stickyImportGroup(groupedRows.value, stickyScrollTop.value, stickyLeading.value)
    : null,
)
watch(groupedRows, async () => {
  if (!isGrouped.value) {
    return
  }
  await nextTick()
  readStickyScroll()
})
const importGroupTitle = (row: ImportScrollerRow) => {
  if (row.groupId === 'today') {
    return t('bookshelf.importGroupToday', 'Today')
  }
  if (row.groupId === 'yesterday') {
    return t('bookshelf.importGroupYesterday', 'Yesterday')
  }
  if (row.groupId === 'week') {
    return t('bookshelf.importGroupWeek', 'Within a week')
  }
  if (row.groupId === 'month') {
    return t('bookshelf.importGroupMonth', 'Within a month')
  }
  return t('bookshelf.importGroupBefore', 'Before {month}/{year}', {
    year: row.year,
    month: row.month,
  })
}

const isFilterEmpty = computed(() => bookshelf.resources.length > 0 && !hasItems.value)
const isTrulyEmpty = computed(() => bookshelf.resources.length === 0)
const hasSelectedFolder = computed(
  () => bookshelf.resolvedFolderId !== ALL_FOLDER_ID,
)
const isNarrowToolbar = computed(
  () => props.pageWidth > 0 && props.pageWidth < NARROW_TOOLBAR_MAX_WIDTH,
)
const showFilterEmptyImport = computed(
  () => hasSelectedFolder.value && isNarrowToolbar.value && !bookshelf.isEditing,
)
const filterEmptyMessage = computed(() => {
  if (
    props.source === 'imported' &&
    bookshelf.keyword.trim() === '' &&
    bookshelf.resolvedFolderId === ALL_FOLDER_ID
  ) {
    return t('bookshelf.recentImportsEmpty', 'No recently imported books')
  }
  return t('bookshelf.filterEmpty', 'No books or documents match the filters')
})
</script>

<template>
  <div
    ref="viewportRef"
    class="relative h-full min-h-0 min-w-0 overflow-hidden"
    :class="bookshelf.isEditing ? '' : 'pb-2'"
    @scroll.passive.capture="onViewportScroll"
  >
    <!--
    <div
      v-if="stickyGroup"
      class="pointer-events-none absolute inset-x-0 z-10 overflow-hidden"
      :style="{
        top: 'var(--shelf-header-h, 0px)',
        height: `${stickyGroup.row.size}px`,
        transform: `translateY(${stickyGroup.offset}px)`,
      }"
    >
      <Transition
        name="import-sticky"
        appear
      >
        <div
          :key="stickyGroup.row.id"
          class="flex h-full items-end gap-1.5 bg-background pb-1 text-xs text-muted-foreground"
          :style="{ paddingInline: `${gridLayout.padX}px` }"
          data-id="bookshelf-import-group-sticky"
        >
          <span>{{ importGroupTitle(stickyGroup.row) }}</span>
          <span class="tabular-nums">{{ stickyGroup.row.count }}</span>
        </div>
      </Transition>
    </div>
    -->
    <RecycleScroller
      v-if="hasItems && isGrouped"
      ref="scrollerRef"
      class="bookshelf-imported__scroller h-full w-full"
      :class="SMALL_SCROLLBAR_CLASS"
      data-id="bookshelf-imported"
      :items="groupedRows"
      :buffer="SCROLL_BUFFER"
      :skip-hover="true"
      key-field="id"
    >
      <template #before>
        <div
          class="h-[calc(var(--shelf-header-h,0px)+0.75rem)]"
          aria-hidden="true"
        />
      </template>
      <template #default="{ item: row }">
        <div
          v-if="row.type === 'header'"
          class="flex h-full items-end gap-1.5 pb-1 text-xs text-muted-foreground"
          :style="{ paddingInline: `${gridLayout.padX}px` }"
          data-id="bookshelf-import-group"
        >
          <span>{{ importGroupTitle(row) }}</span>
          <span class="tabular-nums">{{ row.count }}</span>
        </div>
        <div
          v-else-if="isListMode"
          class="bookshelf-list__row"
          :style="{
            '--bookshelf-list-columns': listColumnCount,
            '--bookshelf-list-col-gap': `${gridLayout.colGap}px`,
            '--bookshelf-list-pad-y': `${listRowGap / 2}px`,
            '--bookshelf-list-pad-x': `${gridLayout.padX}px`,
          }"
        >
          <ResourceItem
            :summary-deps="summaryDeps"
            v-for="(resource, columnIndex) in row.items"
            :key="columnIndex"
            :resource="resource"
            mode="list"
            :is-editing="bookshelf.isEditing"
            :is-selected="bookshelf.isSelected(resource)"
            :is-menu-open="resourceKey(resource) === props.openMenuKey"
            :is-hook-spotlight="isHookSpotlight(resource)"
            @open="emit('open', resource)"
            @detail="emit('detail', resource)"
            @hook="emit('hook', resource)"
            @toggle="bookshelf.toggleSelected(resource)"
            @actions="emit('actions', resource, $event)"
          />
        </div>
        <div
          v-else
          class="bookshelf-grid__row"
          :style="{
            '--bookshelf-columns': gridLayout.columnCount,
            '--bookshelf-cell-width': `${gridLayout.cellWidth}px`,
            '--bookshelf-col-gap': `${gridLayout.colGap}px`,
            '--bookshelf-row-pad-y': `${gridLayout.rowGap / 2}px`,
            '--bookshelf-pad-x': `${gridLayout.padX}px`,
          }"
        >
          <ResourceItem
            :summary-deps="summaryDeps"
            v-for="(resource, columnIndex) in row.items"
            :key="columnIndex"
            :resource="resource"
            mode="grid"
            :is-editing="bookshelf.isEditing"
            :is-selected="bookshelf.isSelected(resource)"
            :is-menu-open="resourceKey(resource) === props.openMenuKey"
            :is-hook-spotlight="isHookSpotlight(resource)"
            @open="emit('open', resource)"
            @detail="emit('detail', resource)"
            @hook="emit('hook', resource)"
            @toggle="bookshelf.toggleSelected(resource)"
            @actions="emit('actions', resource, $event)"
          />
        </div>
      </template>
      <template #after>
        <div
          v-if="props.hasContinueReading || bookshelf.isEditing"
          class="h-20"
          aria-hidden="true"
        />
      </template>
    </RecycleScroller>
    <RecycleScroller
      v-else-if="hasItems && !isListMode"
      :key="`grid-${gridLayout.columnCount}`"
      ref="scrollerRef"
      class="bookshelf-grid__scroller h-full w-full"
      :class="SMALL_SCROLLBAR_CLASS"
      data-id="bookshelf-grid"
      :items="scrollerRows"
      :item-size="gridLayout.itemSize"
      :buffer="SCROLL_BUFFER"
      :skip-hover="true"
      key-field="id"
    >
      <template #before>
        <div
          class="h-[calc(var(--shelf-header-h,0px)+0.75rem)]"
          aria-hidden="true"
        />
      </template>
      <template #default="{ item: row }">
        <div
          class="bookshelf-grid__row"
          :style="{
            '--bookshelf-columns': gridLayout.columnCount,
            '--bookshelf-cell-width': `${gridLayout.cellWidth}px`,
            '--bookshelf-col-gap': `${gridLayout.colGap}px`,
            '--bookshelf-row-pad-y': `${gridLayout.rowGap / 2}px`,
            '--bookshelf-pad-x': `${gridLayout.padX}px`,
          }"
        >
          <ResourceItem
            :summary-deps="summaryDeps"
            v-for="(resource, columnIndex) in row.items"
            :key="columnIndex"
            :resource="resource"
            mode="grid"
            :is-editing="bookshelf.isEditing"
            :is-selected="bookshelf.isSelected(resource)"
            :is-menu-open="resourceKey(resource) === props.openMenuKey"
            :is-hook-spotlight="isHookSpotlight(resource)"
            @open="emit('open', resource)"
            @detail="emit('detail', resource)"
            @hook="emit('hook', resource)"
            @toggle="bookshelf.toggleSelected(resource)"
            @actions="emit('actions', resource, $event)"
          />
        </div>
      </template>
      <template #after>
        <div
          v-if="props.hasContinueReading || bookshelf.isEditing"
          class="h-20"
          aria-hidden="true"
        />
      </template>
    </RecycleScroller>
    <RecycleScroller
      v-else-if="hasItems"
      :key="`list-${listColumnCount}`"
      ref="scrollerRef"
      class="bookshelf-list__scroller h-full w-full"
      :class="SMALL_SCROLLBAR_CLASS"
      data-id="bookshelf-list"
      :items="listRows"
      :item-size="listItemSize"
      :buffer="SCROLL_BUFFER"
      :skip-hover="true"
      key-field="id"
    >
      <template #before>
        <div
          class="h-[calc(var(--shelf-header-h,0px)+0.75rem)]"
          aria-hidden="true"
        />
      </template>
      <template #default="{ item: row }">
        <div
          class="bookshelf-list__row"
          :style="{
            '--bookshelf-list-columns': listColumnCount,
            '--bookshelf-list-col-gap': `${gridLayout.colGap}px`,
            '--bookshelf-list-pad-y': `${listRowGap / 2}px`,
            '--bookshelf-list-pad-x': `${gridLayout.padX}px`,
          }"
        >
          <ResourceItem
            :summary-deps="summaryDeps"
            v-for="(resource, columnIndex) in row.items"
            :key="columnIndex"
            :resource="resource"
            mode="list"
            :is-editing="bookshelf.isEditing"
            :is-selected="bookshelf.isSelected(resource)"
            :is-menu-open="resourceKey(resource) === props.openMenuKey"
            :is-hook-spotlight="isHookSpotlight(resource)"
            @open="emit('open', resource)"
            @detail="emit('detail', resource)"
            @hook="emit('hook', resource)"
            @toggle="bookshelf.toggleSelected(resource)"
            @actions="emit('actions', resource, $event)"
          />
        </div>
      </template>
      <template #after>
        <div
          v-if="props.hasContinueReading || bookshelf.isEditing"
          class="h-20"
          aria-hidden="true"
        />
      </template>
    </RecycleScroller>
    <BookshelfLoadingHint
      v-else-if="bookshelf.isInitialLoading"
      class="pt-[var(--shelf-header-h,0px)]"
    />
    <BookshelfEmptyState
      v-else-if="isTrulyEmpty"
      class="pt-[var(--shelf-header-h,0px)]"
    />
    <div
      v-else-if="isFilterEmpty"
      class="flex h-full min-h-48 flex-col items-center justify-center gap-3 px-3 pt-[var(--shelf-header-h,0px)] text-center"
      data-id="bookshelf-filter-empty"
    >
      <p class="text-sm text-muted-foreground">
        {{ filterEmptyMessage }}
      </p>
      <div
        v-if="showFilterEmptyImport"
        data-id="bookshelf-filter-empty-import"
      >
        <BookshelfAddControls
          :is-narrow="false"
          :show-import-label="true"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.bookshelf-grid__scroller,
.bookshelf-list__scroller,
.bookshelf-imported__scroller {
  position: relative;
  overflow-x: hidden;
  overflow-y: auto;
  padding-bottom: var(--home-tab-h, 0px);
}

.bookshelf-grid__scroller :deep(.vue-recycle-scroller__item-wrapper),
.bookshelf-list__scroller :deep(.vue-recycle-scroller__item-wrapper),
.bookshelf-imported__scroller :deep(.vue-recycle-scroller__item-wrapper) {
  box-sizing: border-box;
}

.bookshelf-grid__scroller :deep(.vue-recycle-scroller__item-view),
.bookshelf-list__scroller :deep(.vue-recycle-scroller__item-view),
.bookshelf-imported__scroller :deep(.vue-recycle-scroller__item-view) {
  box-sizing: border-box;
  width: 100%;
}

.bookshelf-grid__row {
  display: grid;
  box-sizing: border-box;
  height: 100%;
  padding: var(--bookshelf-row-pad-y) var(--bookshelf-pad-x);
  grid-template-columns: repeat(var(--bookshelf-columns), var(--bookshelf-cell-width));
  column-gap: var(--bookshelf-col-gap);
  justify-content: center;
}

.bookshelf-list__row {
  display: grid;
  box-sizing: border-box;
  height: 100%;
  padding: var(--bookshelf-list-pad-y) var(--bookshelf-list-pad-x);
  grid-template-columns: repeat(var(--bookshelf-list-columns), minmax(0, 1fr));
  column-gap: var(--bookshelf-list-col-gap);
}

.import-sticky-enter-active {
  transition: transform 450ms ease;
}

.import-sticky-enter-from {
  transform: translateY(-100%);
}

@media (prefers-reduced-motion: reduce) {
  .import-sticky-enter-active {
    transition: none;
  }

  .import-sticky-enter-from {
    transform: none;
  }
}
</style>
