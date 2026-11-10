<script setup lang="ts">
import { computed } from 'vue'
import { RecycleScroller } from 'vue-virtual-scroller'
import 'vue-virtual-scroller/index.css'
import { useLocale } from '@/i18n'
import { SMALL_SCROLLBAR_CLASS } from '@/styles/thinScrollbar.ts'
import BookshelfAddControls from './BookshelfAddControls.vue'
import BookshelfEmptyState from './BookshelfEmptyState.vue'
import BookshelfLoadingHint from './BookshelfLoadingHint.vue'
import { NARROW_TOOLBAR_MAX_WIDTH } from './bookshelfLayout'
import ResourceItem from './ResourceItem.vue'
import type { BookshelfItem, ResourceItemMenuAnchor } from './types'
import { ALL_FOLDER_ID, resourceKey } from './types'
import { useBookshelfStore } from './useBookshelfStore'
import { useBookshelfViewport } from './useBookshelfViewport'

const SCROLL_BUFFER = 200

const props = withDefaults(
  defineProps<{
    openMenuKey?: string
    hasContinueReading?: boolean
    hookSpotlightId?: string
    pageWidth?: number
  }>(),
  {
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
} = useBookshelfViewport()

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
const filterEmptyMessage = computed(() =>
  t('bookshelf.filterEmpty', 'No books or documents match the filters'),
)
</script>

<template>
  <div
    ref="viewportRef"
    class="h-full min-h-0 min-w-0 overflow-hidden"
    :class="bookshelf.isEditing ? 'pb-20' : 'pb-2'"
  >
    <RecycleScroller
      v-if="hasItems && !isListMode"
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
          class="h-3"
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
          v-if="props.hasContinueReading"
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
          class="h-3"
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
          v-if="props.hasContinueReading"
          class="h-20"
          aria-hidden="true"
        />
      </template>
    </RecycleScroller>
    <BookshelfLoadingHint v-else-if="bookshelf.isInitialLoading" />
    <BookshelfEmptyState v-else-if="isTrulyEmpty" />
    <div
      v-else-if="isFilterEmpty"
      class="flex h-full min-h-48 flex-col items-center justify-center gap-3 px-3 text-center"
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
.bookshelf-list__scroller {
  position: relative;
  overflow-x: hidden;
  overflow-y: auto;
}

.bookshelf-grid__scroller :deep(.vue-recycle-scroller__item-wrapper),
.bookshelf-list__scroller :deep(.vue-recycle-scroller__item-wrapper) {
  box-sizing: border-box;
}

.bookshelf-grid__scroller :deep(.vue-recycle-scroller__item-view),
.bookshelf-list__scroller :deep(.vue-recycle-scroller__item-view) {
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
</style>
