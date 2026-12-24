<script setup lang="ts">
import { useLocale } from '@/i18n'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import FolderTree from './FolderTree.vue'
import { useBookshelfStore } from '@/stores/useBookshelfStore'

const { t } = useLocale()
const bookshelf = useBookshelfStore()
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
      </div>
    </template>
    <FolderTree
      class="h-full min-h-0 border-e-0"
      hide-chrome
      hide-form-handle
    />
  </BottomSheet>
</template>
