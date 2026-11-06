<script setup lang="ts">
import { ref } from 'vue'
import { Plus } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import FolderTree from './FolderTree.vue'
import { useBookshelfStore } from './useBookshelfStore'

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const treeRef = ref<{ openCreateForCurrent: () => void } | null>(null)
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
    @close="bookshelf.setMobileFolderSheetOpen(false)"
  >
    <template #header>
      <div
        v-if="!bookshelf.isInitialLoading"
        class="flex h-10 shrink-0 items-center justify-between gap-1 px-2"
      >
        <span class="truncate px-1 text-xs font-medium text-muted-foreground">
          {{ t('bookshelf.folders', 'Folders') }}
        </span>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          class=" text-muted-foreground hover:bg-accent hover:text-foreground"
          data-id="bookshelf-new-folder"
          :title="t('bookshelf.newFolder', 'New folder')"
          @click="treeRef?.openCreateForCurrent()"
        >
          <Plus class="size-4" />
        </Button>
      </div>
    </template>
    <FolderTree
      ref="treeRef"
      class="h-full min-h-0 border-e-0"
      :enable-drag-reorder="false"
      hide-chrome
    />
  </BottomSheet>
</template>
