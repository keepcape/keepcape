<script setup lang="ts">
import { getHostContext } from '@/hostContext'
import { toBookshelfPorts } from '@/bookshelf/IBookshelfPorts'
import { ref } from 'vue'
import { LoaderCircle, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useLocale } from '@/i18n'
import { useBookshelfStore } from './useBookshelfStore'
import type { BookshelfItem } from './types'

const props = defineProps<{
  resource: BookshelfItem | null
}>()

const emit = defineEmits<{
  close: []
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const shelfPorts = () => toBookshelfPorts(getHostContext())
const isDeleting = ref(false)

const close = () => {
  if (isDeleting.value) {
    return
  }
  emit('close')
}

const onConfirmDelete = async () => {
  const resource = props.resource
  if (isDeleting.value || !resource) {
    return
  }
  isDeleting.value = true
  try {
    await bookshelf.deleteResource(shelfPorts(), resource)
    emit('close')
  } finally {
    isDeleting.value = false
  }
}
</script>

<template>
  <AppModal
    :open="resource != null"
    overlay-id="bookshelf-delete-resource-dialog"
    @close="close"
  >
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      class="absolute end-2 top-2"
      :title="t('reader.close', 'Close')"
      data-id="bookshelf-delete-resource-close"
      :disabled="isDeleting"
      @click="close"
    >
      <X class="size-4" />
    </Button>
    <h2 class="mb-3 pe-8 text-sm font-medium">
      {{ t('bookshelf.deleteConfirm', 'Delete this book?') }}
    </h2>
    <p
      class="mb-5 text-sm leading-relaxed text-muted-foreground"
      data-id="bookshelf-delete-resource-confirm-text"
    >
      {{
        t(
          'bookshelf.deleteSelectedConfirm',
          'This cannot be undone. Notes, highlights, bookmarks, and other data related to these books will also be deleted.',
        )
      }}
    </p>
    <div class="flex justify-end gap-2">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        data-id="bookshelf-delete-resource-cancel"
        :disabled="isDeleting"
        @click="close"
      >
        {{ t('bookshelf.cancel', 'Cancel') }}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="destructive"
        data-id="bookshelf-delete-resource-confirm"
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
