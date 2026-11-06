<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'

withDefaults(
  defineProps<{
    title: string
    description: string
    selected?: boolean
    showChevron?: boolean
    disabled?: boolean
  }>(),
  {
    selected: false,
    showChevron: true,
    disabled: false,
  },
)
</script>

<template>
  <button
    class="flex w-full items-start gap-3 rounded-xl px-3 py-3 text-start disabled:pointer-events-none disabled:opacity-50"
    :class="selected ? 'bg-accent' : 'hover:bg-accent'"
    type="button"
    :disabled="disabled"
  >
    <span
      class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-sm font-medium text-muted-foreground"
    >
      <slot name="icon" />
    </span>
    <span class="min-w-0 flex-1">
      <span class="block truncate text-sm font-medium">{{ title }}</span>
      <span class="mt-0.5 line-clamp-2 text-sm leading-5 text-muted-foreground">{{ description }}</span>
    </span>
    <ChevronRight
      v-if="showChevron"
      class="mt-2.5 size-4 shrink-0 text-muted-foreground rtl:-scale-x-100"
    />
  </button>
</template>
