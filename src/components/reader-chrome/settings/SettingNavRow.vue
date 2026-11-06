<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'

defineProps<{
  label: string
  description?: string
  value?: string
}>()
</script>

<template>
  <button
    class="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-start hover:bg-accent"
    type="button"
  >
    <span class="min-w-0">
      <span class="block text-sm">{{ label }}</span>
      <span
        v-if="description"
        class="mt-0.5 block text-xs text-muted-foreground"
      >{{ description }}</span>
    </span>
    <span class="inline-flex min-w-0 max-w-[60%] items-center gap-1 text-muted-foreground">
      <span
        v-if="value"
        class="min-w-0 truncate text-sm"
        :title="value"
      >{{ value }}</span>
      <ChevronRight class="size-3.5 shrink-0 opacity-70 rtl:-scale-x-100" />
    </span>
  </button>
</template>
