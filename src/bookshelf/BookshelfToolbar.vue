<script setup lang="ts">
import { computed } from 'vue'
import { Folder, Search, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import {
  FOLDER_TREE_BREAKPOINT,
  IMPORT_LABEL_MIN_WIDTH,
  NARROW_TOOLBAR_MAX_WIDTH,
} from './bookshelfLayout'
import { ALL_FOLDER_ID, UNCATEGORIZED_FOLDER_ID } from './types'
import { useBookshelfStore } from './useBookshelfStore'
import BookshelfAddControls from './BookshelfAddControls.vue'
import BookshelfMoreMenu from './BookshelfMoreMenu.vue'
import BookshelfStats from './BookshelfStats.vue'

const props = defineProps<{
  pageWidth: number
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()

const showImportLabel = computed(() => props.pageWidth === 0 || props.pageWidth >= IMPORT_LABEL_MIN_WIDTH)
const isNarrowToolbar = computed(() => props.pageWidth > 0 && props.pageWidth < NARROW_TOOLBAR_MAX_WIDTH)
const selectedUserFolder = computed(() =>
  bookshelf.folders.find((folder) => folder.id === bookshelf.resolvedFolderId),
)
const hasSelectedFolder = computed(
  () => bookshelf.resolvedFolderId !== ALL_FOLDER_ID,
)
const selectedFolderName = computed(() => {
  if (bookshelf.resolvedFolderId === UNCATEGORIZED_FOLDER_ID) {
    return t('bookshelf.folderUncategorized', 'Uncategorized')
  }
  return selectedUserFolder.value?.name ?? ''
})
const showLeftTools = computed(
  () => !bookshelf.isEditing || !isNarrowToolbar.value,
)
const showFolderButton = computed(
  () => !isNarrowToolbar.value || hasSelectedFolder.value,
)
const canShowInlineTree = computed(() => props.pageWidth >= FOLDER_TREE_BREAKPOINT)
const isFolderListOpen = computed(() =>
  canShowInlineTree.value ? bookshelf.isFolderDrawerOpen : bookshelf.isMobileFolderSheetOpen,
)
const onToggleFolderPanel = () => {
  if (canShowInlineTree.value) {
    bookshelf.setFolderDrawerOpen(!bookshelf.isFolderDrawerOpen)
    return
  }
  bookshelf.setMobileFolderSheetOpen(!bookshelf.isMobileFolderSheetOpen)
}
const searchPlaceholder = computed(() =>
  t('bookshelf.filterInFiles', 'Filter in {count} files', { count: bookshelf.resources.length }),
)
const hasKeyword = computed(() => bookshelf.keyword.trim() !== '')
const matchedCount = computed(() => bookshelf.filteredResources.length)
const showSearch = computed(() => !bookshelf.isEditing || !isNarrowToolbar.value)

const onClearSelectedFolder = () => {
  bookshelf.setSelectedFolder(ALL_FOLDER_ID)
}
</script>

<template>
  <header
    class="flex shrink-0 items-center gap-2 px-4 py-2"
    :class="bookshelf.isEditing ? 'flex-wrap' : 'justify-between'"
  >
    <div
      v-if="showLeftTools"
      class="flex min-w-0 items-center gap-1"
    >
      <BookshelfStats
        v-if="!isNarrowToolbar"
        class="min-w-0"
      />
      <Button
        v-if="showFolderButton"
        type="button"
        size="icon-sm"
        :variant="isFolderListOpen ? 'secondary' : 'ghost'"
        data-id="bookshelf-folder-toggle"
        :title="t('bookshelf.folders', 'Folders')"
        :aria-expanded="isFolderListOpen"
        @click="onToggleFolderPanel"
      >
        <Folder class="size-3.5"/>
      </Button>
      <template v-if="hasSelectedFolder">
        <span
          class="min-w-0 truncate text-sm text-muted-foreground"
          data-id="bookshelf-selected-folder-name"
          :title="selectedFolderName"
        >
          {{ selectedFolderName }}
        </span>
        <Button
          type="button"
          size="icon-sm"
          class="size-6 text-muted-foreground hover:bg-accent hover:text-foreground"
          variant="ghost"
          data-id="bookshelf-clear-folder"
          :title="t('bookshelf.clearFolderFilter', 'Clear folder filter')"
          @click="onClearSelectedFolder"
        >
          <X />
        </Button>
      </template>
      <BookshelfMoreMenu
        v-if="!bookshelf.isEditing"
        :is-narrow-toolbar="isNarrowToolbar"
      />
    </div>
    <div
      v-if="bookshelf.isEditing"
      class="flex min-w-0 flex-1 items-center px-2"
      :class="showSearch || !showLeftTools ? 'justify-center' : 'justify-end'"
      data-id="bookshelf-batch"
    >
      <div class="flex shrink-0 items-center gap-4">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          class="px-2 bg-muted text-muted-foreground hover:bg-accent hover:text-foreground"
          data-id="bookshelf-cancel-edit"
          @click="bookshelf.setEditing(false)"
        >
          {{ t('bookshelf.cancel', 'Cancel') }}
        </Button>
        <span class="px-2 text-xs text-muted-foreground">
          {{ t('bookshelf.selectedCount', '{count} selected', { count: bookshelf.selectedCount }) }}
        </span>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          class="px-2 bg-muted text-muted-foreground hover:bg-accent hover:text-foreground"
          data-id="bookshelf-select-all"
          @click="bookshelf.toggleSelectAll()"
        >
          {{ t('bookshelf.selectAll', 'Select all') }}
        </Button>
      </div>
    </div>
    <div
      v-if="showSearch"
      class="flex items-center px-2"
      :class="bookshelf.isEditing ? 'ms-auto min-w-48 max-w-md shrink-0 justify-end' : 'min-w-0 flex-1 justify-center'"
    >
      <div
        class="flex h-8 items-center gap-2 rounded-md bg-muted/50 px-2"
        :class="bookshelf.isEditing ? 'w-48 sm:w-36' : 'w-full max-w-md'"
      >
        <Search class="size-4 shrink-0 text-muted-foreground" />
        <input
          class="h-full min-w-0 flex-1 appearance-none bg-transparent text-sm outline-none "
          type="search"
          data-id="bookshelf-search"
          :value="bookshelf.keyword"
          :placeholder="searchPlaceholder"
          :aria-label="searchPlaceholder"
          @input="bookshelf.setKeyword(($event.target as HTMLInputElement).value)"
        >
        <span
          v-if="hasKeyword"
          class="shrink-0 tabular-nums text-xs text-muted-foreground"
          data-id="bookshelf-search-count"
        >
          {{ matchedCount }}
        </span>
      </div>
    </div>
    <div
      v-if="!bookshelf.isEditing && !(hasSelectedFolder && isNarrowToolbar)"
      class="flex shrink-0 items-center justify-end"
    >
      <BookshelfAddControls
        :is-narrow="isNarrowToolbar"
        :show-import-label="showImportLabel"
      />
    </div>
  </header>
</template>
