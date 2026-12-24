<script setup lang="ts">
import { Folder, X } from '@lucide/vue'
import { useLocale } from '@/i18n'

defineProps<{
  name: string
}>()

const emit = defineEmits<{
  open: []
  close: []
}>()

const { t } = useLocale()
</script>

<template>
  <div
    class="flex w-max max-w-[min(28rem,100%)] items-center rounded-full border border-border bg-popover/95 px-2.5 py-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.14)] backdrop-blur-sm"
    data-id="bookshelf-folder-capsule"
  >
    <button
      class="flex min-w-0 items-center gap-2 rounded-full py-2 ps-3 pe-3 text-start hover:bg-accent"
      type="button"
      data-id="bookshelf-folder-capsule-open"
      :title="t('bookshelf.folders', 'Folders')"
      @click="emit('open')"
    >
      <Folder class="size-4 shrink-0 text-muted-foreground" />
      <span class="truncate text-sm font-medium">
        {{ name }}
      </span>
    </button>
    <button
      class="inline-flex shrink-0 items-center justify-center rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
      type="button"
      data-id="bookshelf-folder-capsule-close"
      :title="t('bookshelf.clearFolderFilter', 'Clear folder filter')"
      :aria-label="t('bookshelf.clearFolderFilter', 'Clear folder filter')"
      @click="emit('close')"
    >
      <X class="size-4" />
    </button>
  </div>
</template>
