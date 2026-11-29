<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'
import { useSlots } from 'vue'

defineProps<{
  label: string
  value: string
}>()

const slots = useSlots()
</script>

<template>
  <button
    class="flex w-full flex-col items-stretch gap-0.5 rounded px-3 py-1.5 text-start text-sm hover:bg-accent"
    type="button"
  >
    <span class="flex min-w-0 items-center gap-2">
      <slot name="icon" />
      <span class="min-w-0">{{ label }}</span>
    </span>
    <span
      class="flex w-full min-w-0 items-center gap-1 text-muted-foreground"
      :class="slots.icon ? 'ps-6' : ''"
    >
      <span class="min-w-0 flex-1 truncate" :title="value">{{ value }}</span>
      <ChevronRight class="size-3.5 shrink-0 opacity-70 rtl:-scale-x-100" />
    </span>
  </button>
</template>
