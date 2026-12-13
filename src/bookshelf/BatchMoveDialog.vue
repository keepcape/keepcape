<script setup lang="ts">
import { computed, ref } from 'vue'
import { Plus, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { AppModal } from '@/components/ui/overlay'
import { useUiTextDirection } from '@/components/reader-chrome/textDirection'
import { useLocale } from '@/i18n'
import { DomNotifier } from '@/notifier/DomNotifier'
import FolderTree from './FolderTree.vue'
import { UNCATEGORIZED_FOLDER_ID, type BookshelfItem } from './types'
import { useBookshelfStore } from './useBookshelfStore'

const props = withDefaults(
  defineProps<{
    open?: boolean
    resources?: BookshelfItem[]
    sheet?: boolean
  }>(),
  { open: true, sheet: false },
)

const emit = defineEmits<{
  close: []
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const uiDir = useUiTextDirection()
const notifier = new DomNotifier()
const treeRef = ref<{ openCreateRoot: () => void } | null>(null)
const hasUserFolders = computed(() => bookshelf.folders.length > 0)
const swipeHint = computed(() =>
  uiDir.value === 'rtl'
    ? t('bookshelf.folderSwipeHintRtl', 'Swipe right on a folder name for more actions')
    : t('bookshelf.folderSwipeHint', 'Swipe left on a folder name for more actions'),
)

const folderNameOf = (folderId: string | null) => {
  if (!folderId) {
    return t('bookshelf.folderUncategorized', 'Uncategorized')
  }
  return bookshelf.folders.find((folder) => folder.id === folderId)?.name
    ?? t('bookshelf.folderUncategorized', 'Uncategorized')
}

const close = () => {
  emit('close')
}

const bookTitleOf = (resource: BookshelfItem) =>
  resource.title?.trim() || resource.fileName || t('tabs.untitled', 'Untitled')

const onMoveToFolder = async (folderId: string | null) => {
  const moving = props.resources
  const count = await bookshelf.moveResourcesToFolder(folderId, moving)
  close()
  if (count <= 0) {
    return
  }
  const folder = folderNameOf(folderId)
  if (moving?.length === 1 && moving[0]) {
    notifier.success(t(
      'bookshelf.movedBook',
      'Moved “{title}” to {folder}',
      { title: bookTitleOf(moving[0]), folder },
    ))
    return
  }
  notifier.success(t(
    'bookshelf.movedSelected',
    'Moved {count} selected files to {folder}',
    { count, folder },
  ))
}

const onChooseFolder = (folderId: string) => {
  const target = folderId === UNCATEGORIZED_FOLDER_ID ? null : folderId
  void onMoveToFolder(target)
}
</script>

<template>
  <BottomSheet
    v-if="sheet && open"
    fill
    max-height="70%"
    overlay-class="z-50"
    overlay-id="bookshelf-move-dialog"
    backdrop-id="bookshelf-move-backdrop"
    panel-id="bookshelf-move-panel"
    panel-class="bg-background"
    :backdrop-aria-label="t('reader.close', 'Close')"
    @close="close"
  >
    <template #header>
      <div
        v-if="!bookshelf.isInitialLoading"
        class="flex shrink-0 flex-col justify-center gap-0.5 px-2 py-2"
      >
        <span class="truncate px-1 text-xs font-medium text-muted-foreground">
          {{ t('bookshelf.moveTo', 'Move to…') }}
        </span>
        <span
          v-if="hasUserFolders"
          class="truncate px-1 text-xs leading-4 text-muted-foreground/70 [@media(hover:hover)]:hidden"
        >
          {{ swipeHint }}
        </span>
      </div>
    </template>
    <div class="flex h-full min-h-0 flex-col">
      <div
        class="min-h-0 flex-1"
        data-id="bookshelf-move-menu"
      >
        <FolderTree
          ref="treeRef"
          class="h-full border-e-0"
          variant="pick"
          hide-chrome
          hide-form-handle
          :enable-drag-reorder="false"
          @choose="onChooseFolder"
        />
      </div>
      <div class="shrink-0 border-t px-3 py-2">
        <button
          class="flex w-full items-center justify-center gap-2 rounded px-2 py-2 text-sm hover:bg-accent"
          type="button"
          data-id="bookshelf-move-new-folder"
          @click="treeRef?.openCreateRoot()"
        >
          <Plus class="size-4 shrink-0 text-muted-foreground" />
          {{ t('bookshelf.newFolder', 'New folder') }}
        </button>
      </div>
    </div>
  </BottomSheet>
  <AppModal
    v-else-if="!sheet"
    :open="open"
    overlay-id="bookshelf-move-dialog"
    panel-class="flex h-[min(32rem,85dvh)] w-[min(320px,100%)] flex-col p-0"
    @close="close"
  >
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      class="absolute end-2 top-2 z-10"
      :title="t('reader.close', 'Close')"
      data-id="bookshelf-move-close"
      @click="close"
    >
      <X class="size-4" />
    </Button>
    <h2 class="shrink-0 px-5 pb-3 pt-5 pe-10 text-sm font-medium">
      {{ t('bookshelf.moveTo', 'Move to…') }}
    </h2>
    <div
      class="min-h-0 flex-1"
      data-id="bookshelf-move-menu"
    >
      <FolderTree
        ref="treeRef"
        class="h-full border-e-0"
        variant="pick"
        hide-chrome
        :enable-drag-reorder="false"
        @choose="onChooseFolder"
      />
    </div>
    <div class="shrink-0 border-t px-3 py-2">
      <button
        class="flex w-full items-center justify-center gap-2 rounded px-2 py-2 text-sm hover:bg-accent"
        type="button"
        data-id="bookshelf-move-new-folder"
        @click="treeRef?.openCreateRoot()"
      >
        <Plus class="size-4 shrink-0 text-muted-foreground" />
        {{ t('bookshelf.newFolder', 'New folder') }}
      </button>
    </div>
  </AppModal>
</template>
