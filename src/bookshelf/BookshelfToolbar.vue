<script setup lang="ts">
import { computed } from 'vue'
import { Check, Folder, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import { FOLDER_TREE_BREAKPOINT } from './bookshelfLayout'
import { ALL_FOLDER_ID, UNCATEGORIZED_FOLDER_ID } from './types'
import { useBookshelfStore } from './useBookshelfStore'
import BookshelfStats from './BookshelfStats.vue'

const props = withDefaults(
  defineProps<{
    fill?: boolean
    shellWidth?: number
  }>(),
  {
    shellWidth: 0,
  },
)

const { t } = useLocale()
const bookshelf = useBookshelfStore()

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
const onClearSelectedFolder = () => {
  bookshelf.setSelectedFolder(ALL_FOLDER_ID)
}
const canShowInlineTree = computed(() => props.shellWidth >= FOLDER_TREE_BREAKPOINT)
const isFolderListOpen = computed(() =>
  canShowInlineTree.value ? bookshelf.isFolderDrawerOpen : bookshelf.isMobileFolderSheetOpen,
)
const onToggleFolders = () => {
  if (isFolderListOpen.value) {
    bookshelf.dismissFolderList()
    return
  }
  if (canShowInlineTree.value) {
    bookshelf.setFolderDrawerOpen(true)
    return
  }
  bookshelf.setMobileFolderSheetOpen(true)
}
</script>

<template>
  <div class="flex min-w-0 items-center">
  <div
    v-if="bookshelf.isEditing"
    class="flex min-w-0 items-center gap-2"
    :class="fill ? 'w-full justify-between' : ''"
    data-id="bookshelf-batch"
  >
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      data-id="bookshelf-cancel-edit"
      :title="t('bookshelf.cancel', 'Cancel')"
      @click="bookshelf.setEditing(false)"
    >
      <X class="size-4" />
    </Button>
    <span class="px-1 text-sm text-muted-foreground">
      {{ t('bookshelf.selectedCount', '{count} selected', { count: bookshelf.selectedCount }) }}
    </span>
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      data-id="bookshelf-select-all"
      :title="t('bookshelf.selectAll', 'Select all')"
      :aria-pressed="bookshelf.isSelectAll"
      @click="bookshelf.toggleSelectAll()"
    >
      <span
        class="flex size-4 items-center justify-center rounded-full border"
        :class="bookshelf.isSelectAll ? 'border-brand-primary bg-brand-primary text-brand-primary-foreground' : 'border-muted-foreground/50'"
      >
        <Check
          v-if="bookshelf.isSelectAll"
          class="size-3"
          :stroke-width="2.75"
        />
      </span>
    </Button>
  </div>
  <div
    v-else
    class="flex min-w-0 items-center gap-1"
  >
    <BookshelfStats class="min-w-0" />
    <Button
      v-if="!hasSelectedFolder"
      type="button"
      size="icon-sm"
      variant="ghost"
      :class="isFolderListOpen ? 'text-brand-primary/80 hover:text-brand-primary' : 'text-foreground/55'"
      data-id="bookshelf-folder-toggle"
      :title="t('bookshelf.folders', 'Folders')"
      :aria-pressed="isFolderListOpen"
      @click="onToggleFolders"
    >
      <Folder class="size-3.5" />
    </Button>
    <template v-if="hasSelectedFolder">
      <span
        class="max-w-24 min-w-0 truncate text-xs text-muted-foreground"
        data-id="bookshelf-selected-folder-name"
        :title="selectedFolderName"
      >
        {{ selectedFolderName }}
      </span>
      <Button
        type="button"
        size="icon-sm"
        class="group/hit -m-1 size-8 bg-transparent p-0 text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:pointer-events-auto focus-visible:opacity-100"
        :class="canShowInlineTree ? '[@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/shelf-header:pointer-events-auto [@media(hover:hover)]:group-hover/shelf-header:opacity-100' : ''"
        variant="ghost"
        data-id="bookshelf-clear-folder"
        :title="t('bookshelf.clearFolderFilter', 'Clear folder filter')"
        @click="onClearSelectedFolder"
      >
        <span class="inline-flex size-6 items-center justify-center rounded-md group-hover/hit:bg-accent">
          <X :stroke-width="1.5" />
        </span>
      </Button>
    </template>
  </div>
  </div>
</template>
