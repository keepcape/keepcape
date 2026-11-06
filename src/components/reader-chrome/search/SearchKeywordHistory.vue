<script setup lang="ts">
import { X } from '@lucide/vue'
import type { KeywordDescriptor } from '@/services/search'

defineProps<{
  items: KeywordDescriptor[]
  t: (key: string, fallback: string) => string
}>()

const emit = defineEmits<{
  select: [keyword: string]
  remove: [keyword: string]
}>()
</script>

<template>
  <div
    class="thin-scrollbar flex max-h-28 min-w-0 flex-wrap content-start gap-1.5 overflow-y-auto px-2 py-1.5"
    :aria-label="t('reader.searchHistory', 'Recent searches')"
  >
    <div
      v-for="item in items"
      :key="`${item.keyword}-${item.createdAt}`"
      class="group/chip relative max-w-36"
    >
      <button
        type="button"
        class="w-full truncate rounded-md bg-muted px-2 py-1 pe-3.5 text-xs text-foreground hover:bg-accent"
        :title="item.keyword"
        @click="emit('select', item.keyword)"
      >
        {{ item.keyword }}
      </button>
      <button
        type="button"
        class="absolute end-0 top-0 hidden size-3.5 items-center justify-center rounded-full bg-muted-foreground text-background shadow-sm group-hover/chip:flex"
        :title="t('reader.searchRemoveKeyword', 'Remove')"
        :aria-label="t('reader.searchRemoveKeyword', 'Remove')"
        @click.stop="emit('remove', item.keyword)"
      >
        <X class="size-2.5" />
      </button>
    </div>
  </div>
</template>
