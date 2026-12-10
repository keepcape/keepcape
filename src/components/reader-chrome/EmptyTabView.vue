<script setup lang="ts">
import { ref } from 'vue'
import { formatCatalogAccept } from '@/mediaTypes/formatCatalog'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'

const emit = defineEmits<{
  openFile: [file: File]
  openFromShelf: []
}>()

const { t } = useLocale()
const fileInputEl = ref<HTMLInputElement | null>(null)
const fileAccept = formatCatalogAccept()

const onPickLocal = () => {
  fileInputEl.value?.click()
}

const onOpenFile = (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) {
    emit('openFile', file)
  }
}
</script>

<template>
  <div
    class="flex h-full w-full items-center justify-center pt-safe-t pb-safe-b ps-[max(1.5rem,var(--safe-l))] pe-[max(1.5rem,var(--safe-r))]"
    data-id="empty-tab"
  >
    <div class="flex w-full max-w-sm flex-col items-center gap-5">
      <h2 class="text-base font-medium">
        {{ t('reader.open', 'Open file') }}
      </h2>
      <div class="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
        <Button
          variant="outline"
          type="button"
          class="w-full sm:w-auto"
          data-id="open-from-shelf"
          @click="emit('openFromShelf')"
        >
          {{ t('reader.openFromShelf', 'Open from shelf') }}
        </Button>
        <Button
          variant="outline"
          type="button"
          class="w-full sm:w-auto"
          data-id="open-from-local"
          @click="onPickLocal"
        >
          {{ t('reader.openFromLocal', 'Open from device') }}
        </Button>
      </div>
      <input
        ref="fileInputEl"
        class="sr-only"
        type="file"
        :accept="fileAccept"
        @change="onOpenFile"
      >
    </div>
  </div>
</template>
