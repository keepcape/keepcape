<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { formatFileSize } from '@foxycape/core/kernal/common/data'
import { X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useLocale } from '@/i18n'
import { officialCloudFileSize } from '@/bookshelf/syncStatus'
import type { BookshelfItem } from '@/bookshelf/types'

const props = defineProps<{
  resources: BookshelfItem[]
}>()

const emit = defineEmits<{
  close: []
  confirm: []
}>()

const { t } = useLocale()
const shown = ref<BookshelfItem[]>([])

watch(
  () => props.resources,
  (resources) => {
    if (resources.length > 0) {
      shown.value = resources
    }
  },
  { immediate: true },
)

const sizeLabel = computed(() => formatFileSize(shown.value.reduce(
  (sum, item) => sum + officialCloudFileSize(item),
  0,
)))

const confirmText = computed(() => {
  if (shown.value.length > 1) {
    return t(
      'bookshelf.doNotSyncConfirmBatch',
      'This removes the cloud files for {count} books (about {size}). They still open on this device. Notes, highlights, and bookmarks stay. Other devices will not download these files. This does not delete the books.',
      { count: props.resources.length, size: sizeLabel.value },
    )
  }
  return t(
    'bookshelf.doNotSyncConfirm',
    'This removes the book file from official cloud storage (about {size}). It still opens on this device. Notes, highlights, and bookmarks stay. Other devices will not download this file. This does not delete the book.',
    { size: sizeLabel.value },
  )
})
</script>

<template>
  <AppModal
    :open="resources.length > 0"
    overlay-id="bookshelf-stop-sync-dialog"
    @close="emit('close')"
  >
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      class="absolute end-2 top-2"
      :title="t('reader.close', 'Close')"
      data-id="bookshelf-no-sync-close"
      @click="emit('close')"
    >
      <X class="size-4" />
    </Button>
    <h2 class="mb-3 pe-8 text-sm font-medium">
      {{ t('bookshelf.doNotSyncConfirmTitle', 'Stop syncing and free cloud space?') }}
    </h2>
    <p
      class="mb-5 text-sm leading-relaxed text-muted-foreground"
      data-id="bookshelf-no-sync-confirm-text"
    >
      {{ confirmText }}
    </p>
    <div class="flex justify-end gap-2">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        data-id="bookshelf-no-sync-cancel"
        @click="emit('close')"
      >
        {{ t('bookshelf.cancel', 'Cancel') }}
      </Button>
      <Button
        type="button"
        size="sm"
        data-id="bookshelf-no-sync-confirm"
        @click="emit('confirm')"
      >
        {{ t('bookshelf.doNotSyncConfirmAction', 'Stop syncing') }}
      </Button>
    </div>
  </AppModal>
</template>
