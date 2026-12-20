<script setup lang="ts">
import { getHostContext } from '@/hostContext'
import { toBookshelfPorts } from '@/bookshelf/IBookshelfPorts'
import { computed, ref, watch } from 'vue'
import { LoaderCircle, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useLocale } from '@/i18n'
import type { BookshelfItem } from './types'
import { useBookshelfStore } from './useBookshelfStore'

const props = defineProps<{
  resource: BookshelfItem | null
}>()

const emit = defineEmits<{
  close: []
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const shelfPorts = () => toBookshelfPorts(getHostContext())
const titleValue = ref('')
const authorValue = ref('')
const isSaving = ref(false)

watch(
  () => props.resource,
  (resource) => {
    if (!resource) {
      return
    }
    titleValue.value = resource.title ?? ''
    authorValue.value = resource.author ?? ''
  },
  { immediate: true },
)

const canConfirm = computed(() => {
  return titleValue.value.trim() !== '' || authorValue.value.trim() !== ''
})

const close = () => {
  emit('close')
}

const onConfirm = async () => {
  if (!canConfirm.value || isSaving.value) {
    return
  }
  isSaving.value = true
  try {
    const resource = props.resource
    if (!resource) {
      return
    }
    await bookshelf.updateResourceFields(shelfPorts(), resource, {
      title: titleValue.value.trim(),
      author: authorValue.value.trim(),
    })
    close()
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <AppModal
    :open="resource != null"
    overlay-id="edit-resource-dialog"
    @close="close"
  >
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        class="absolute end-2 top-2"
        :title="t('reader.close', 'Close')"
        data-id="edit-resource-close"
        @click="close"
      >
        <X class="size-4" />
      </Button>
      <h2 class="mb-4 pe-8 text-sm font-medium">
        {{ t('bookshelf.editBook', 'Edit') }}
      </h2>
      <label class="mb-3 flex flex-col gap-1.5">
        <span class="text-sm">{{ t('bookshelf.bookTitle', 'Title') }}</span>
        <textarea
          v-model="titleValue"
          class="min-h-20 w-full resize-none rounded-md border bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
          maxlength="150"
          data-id="edit-resource-title"
        />
      </label>
      <label class="mb-4 flex flex-col gap-1.5">
        <span class="text-sm">{{ t('bookshelf.bookAuthor', 'Author') }}</span>
        <input
          v-model="authorValue"
          class="h-9 w-full rounded-md border bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
          type="text"
          maxlength="100"
          data-id="edit-resource-author"
        >
      </label>
      <div class="flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          data-id="edit-resource-cancel"
          @click="close"
        >
          {{ t('bookshelf.cancel', 'Cancel') }}
        </Button>
        <Button
          type="button"
          size="sm"
          data-id="edit-resource-confirm"
          :disabled="!canConfirm || isSaving"
          @click="onConfirm"
        >
          <LoaderCircle
            v-if="isSaving"
            class="size-4 animate-spin"
          />
          {{ t('bookshelf.confirm', 'OK') }}
        </Button>
      </div>
  </AppModal>
</template>
