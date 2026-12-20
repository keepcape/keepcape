<script setup lang="ts">
import { getHostContext } from '@/hostContext'
import { toBookshelfPorts } from '@/bookshelf/IBookshelfPorts'
import { computed, ref, watch } from 'vue'
import { LoaderCircle, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useLocale } from '@/i18n'
import { useBookshelfStore } from './useBookshelfStore'

const props = defineProps<{
  folderId: string
}>()

const emit = defineEmits<{
  close: []
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const shelfPorts = () => toBookshelfPorts(getHostContext())
const isDeleting = ref(false)
const shownId = ref('')

watch(
  () => props.folderId,
  (folderId) => {
    if (folderId) {
      shownId.value = folderId
    }
  },
  { immediate: true },
)

const folderName = computed(() =>
  bookshelf.folders.find((folder) => folder.id === shownId.value)?.name?.trim() ?? '',
)

const close = () => {
  if (isDeleting.value) {
    return
  }
  emit('close')
}

const onConfirmDelete = async () => {
  if (isDeleting.value) {
    return
  }
  isDeleting.value = true
  try {
    await bookshelf.deleteFolder(shelfPorts(), shownId.value)
    emit('close')
  } finally {
    isDeleting.value = false
  }
}
</script>

<template>
  <AppModal
    :open="Boolean(folderId)"
    overlay-id="bookshelf-delete-folder-dialog"
    panel-class="w-[min(320px,100%)]"
    @close="close"
  >
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      class="absolute end-2 top-2"
      :title="t('reader.close', 'Close')"
      data-id="bookshelf-delete-folder-close"
      :disabled="isDeleting"
      @click="close"
    >
      <X class="size-4" />
    </Button>
    <h2 class="mb-3 pe-8 text-sm font-medium">
      {{ t('bookshelf.deleteFolder', 'Delete') }}
    </h2>
    <p
      v-if="folderName"
      class="mb-2 truncate text-sm"
      data-id="bookshelf-delete-folder-name"
    >
      {{ folderName }}
    </p>
    <p
      class="mb-5 text-sm leading-relaxed text-muted-foreground"
      data-id="bookshelf-delete-folder-confirm-text"
    >
      {{ t('bookshelf.deleteFolderConfirm', 'Books in this folder will move to Uncategorized.') }}
    </p>
    <div class="flex justify-end gap-2">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        data-id="bookshelf-delete-folder-cancel"
        :disabled="isDeleting"
        @click="close"
      >
        {{ t('bookshelf.cancel', 'Cancel') }}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="destructive"
        data-id="bookshelf-delete-folder-confirm"
        :disabled="isDeleting"
        @click="onConfirmDelete"
      >
        <LoaderCircle
          v-if="isDeleting"
          class="size-4 animate-spin"
        />
        {{
          isDeleting
            ? t('bookshelf.deleting', 'Deleting')
            : t('bookshelf.delete', 'Delete')
        }}
      </Button>
    </div>
  </AppModal>
</template>
