<script setup lang="ts">
import { Search } from '@lucide/vue'

defineProps<{
  modelValue: string
  placeholder: string
  disabled?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()
</script>

<template>
  <div
    class="flex shrink-0 px-3 py-2"
    data-id="bookshelf-cloud-search"
  >
    <div
      class="flex h-8 w-full items-center gap-2 rounded-md bg-muted/50 px-2"
      :class="disabled ? 'opacity-60' : ''"
    >
      <Search class="size-4 shrink-0 text-muted-foreground" />
      <input
        class="h-full min-w-0 flex-1 appearance-none bg-transparent text-sm outline-none disabled:cursor-not-allowed"
        type="search"
        data-id="bookshelf-cloud-search-input"
        :value="modelValue"
        :placeholder="placeholder"
        :aria-label="placeholder"
        :disabled="disabled"
        @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
      >
    </div>
  </div>
</template>
