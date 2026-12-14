<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'
import { SettingHint, SettingLabel, SettingValue } from '@/components/ui/setting-text'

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
      <SettingLabel class="block">{{ label }}</SettingLabel>
      <SettingHint
        v-if="description"
        class="mt-0.5 block"
      >{{ description }}</SettingHint>
    </span>
    <span class="inline-flex min-w-0 max-w-[60%] items-center gap-1 text-muted-foreground/80">
      <SettingValue
        v-if="value"
        class="min-w-0 truncate"
        :title="value"
      >{{ value }}</SettingValue>
      <ChevronRight class="size-3.5 shrink-0 opacity-70 rtl:-scale-x-100" />
    </span>
  </button>
</template>
