<script setup lang="ts">
import { getHostContext } from '@/hostContext'
import { toBookshelfPorts } from '@/bookshelf/IBookshelfPorts'
import { ref } from 'vue'
import { LoaderCircle, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useLocale } from '@/i18n'
import { DomNotifier } from '@/notifier/DomNotifier'
import { useBookshelfStore } from './useBookshelfStore'

withDefaults(
  defineProps<{
    open?: boolean
  }>(),
  { open: true },
)

const emit = defineEmits<{
  close: []
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const shelfPorts = () => toBookshelfPorts(getHostContext())
const notifier = new DomNotifier()
const isDeleting = ref(false)

const close = () => {
  if (isDeleting.value) {
    return
  }
  emit('close')
}

const onConfirmDeleteSelected = async () => {
  if (isDeleting.value) {
    return
  }
  isDeleting.value = true
  try {
    const count = await bookshelf.deleteSelected(shelfPorts())
    emit('close')
    if (count > 0) {
      notifier.success(t('bookshelf.deletedSelected', 'Deleted {count} selected files', { count }))
    }
  } finally {
    isDeleting.value = false
  }
}
</script>

<template>
  <AppModal
    :open="open"
    overlay-id="bookshelf-delete-dialog"
    @close="close"
  >
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        class="absolute end-2 top-2"
        :title="t('reader.close', 'Close')"
        data-id="bookshelf-delete-close"
        :disabled="isDeleting"
        @click="close"
      >
        <X class="size-4" />
      </Button>
      <h2 class="mb-3 pe-8 text-sm font-medium">
        {{ t('bookshelf.deleteSelectedTitle', 'Delete the selected books?') }}
      </h2>
      <p
        class="mb-5 text-sm leading-relaxed text-muted-foreground"
        data-id="bookshelf-delete-confirm-text"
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
          data-id="bookshelf-delete-cancel"
          :disabled="isDeleting"
          @click="close"
        >
          {{ t('bookshelf.cancel', 'Cancel') }}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="destructive"
          data-id="bookshelf-confirm-delete"
          :disabled="isDeleting"
          @click="onConfirmDeleteSelected"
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
