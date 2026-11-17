<script setup lang="ts">
import { computed } from 'vue'
import { Check, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import { ALL_FOLDER_ID, UNCATEGORIZED_FOLDER_ID } from './types'
import { useBookshelfStore } from './useBookshelfStore'
import BookshelfStats from './BookshelfStats.vue'

defineProps<{
  fill?: boolean
}>()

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
        class="size-6 text-muted-foreground hover:bg-accent hover:text-foreground"
        variant="ghost"
        data-id="bookshelf-clear-folder"
        :title="t('bookshelf.clearFolderFilter', 'Clear folder filter')"
        @click="onClearSelectedFolder"
      >
        <X />
      </Button>
    </template>
  </div>
  </div>
</template>
