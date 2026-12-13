<script setup lang="ts">
import { computed } from 'vue'
import { useLocale } from '@/i18n'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { useUiTextDirection } from '@/components/reader-chrome/textDirection'
import FolderTree from './FolderTree.vue'
import { useBookshelfStore } from './useBookshelfStore'

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const uiDir = useUiTextDirection()
const hasUserFolders = computed(() => bookshelf.folders.length > 0)
const swipeHint = computed(() =>
  uiDir.value === 'rtl'
    ? t('bookshelf.folderSwipeHintRtl', 'Swipe right on a folder name for more actions')
    : t('bookshelf.folderSwipeHint', 'Swipe left on a folder name for more actions'),
)
</script>

<template>
  <BottomSheet
    fill
    max-height="70%"
    overlay-class="z-30"
    overlay-id="bookshelf-folder-drawer"
    backdrop-id="bookshelf-folder-backdrop"
    panel-class="bg-background"
    :backdrop-aria-label="t('tabs.hideSidebar', 'Hide sidebar')"
    @close="bookshelf.dismissFolderList()"
  >
    <template #header>
      <div
        v-if="!bookshelf.isInitialLoading"
        class="flex shrink-0 flex-col justify-center gap-0.5 px-2 py-2"
      >
        <span class="truncate px-1 text-xs font-medium text-muted-foreground">
          {{ t('bookshelf.folders', 'Folders') }}
        </span>
        <span
          v-if="hasUserFolders"
          class="truncate px-1 text-xs leading-4 text-muted-foreground/70 [@media(hover:hover)]:hidden"
        >
          {{ swipeHint }}
        </span>
      </div>
    </template>
    <FolderTree
      class="h-full min-h-0 border-e-0"
      :enable-drag-reorder="false"
      hide-chrome
      hide-form-handle
    />
  </BottomSheet>
</template>
