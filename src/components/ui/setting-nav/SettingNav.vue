<script setup lang="ts">
import type { ClassValue } from 'clsx'
import { ChevronRight } from '@lucide/vue'
import { cn } from '@/lib/utils'
import { SettingHint, SettingLabel, SettingValue } from '@/components/ui/setting-text'

const props = defineProps<{
  label: string
  value?: string
  description?: string
  disabled?: boolean
  /** Compact row for tight lists: less padding, and the current value is capped so the label is not limited to 40%. */
  dense?: boolean
  class?: ClassValue
}>()
</script>

<template>
  <button
    type="button"
    :class="cn(
      'flex w-full flex-col rounded text-start hover:bg-accent',
      dense ? 'gap-2 px-2 py-0.5' : 'gap-0.5 px-3 py-3',
      disabled ? 'pointer-events-none opacity-50' : '',
      props.class,
    )"
    :disabled="disabled"
  >
    <span
      class="flex w-full items-center justify-between"
      :class="dense ? 'gap-2' : 'gap-3'"
    >
      <span
        class="flex min-w-0 items-center gap-3 text-start"
        :class="dense ? 'py-1.5' : 'max-w-[40%]'"
      >
        <SettingLabel class="truncate" :title="label">{{ label }}</SettingLabel>
      </span>
      <span
        class="inline-flex min-w-0 items-center gap-1 overflow-hidden text-muted-foreground/80"
        :class="dense ? 'max-w-[70%] px-2 py-1.5' : 'flex-1 origin-center justify-end'"
      >
        <SettingValue
          v-if="value"
          class="min-w-0 truncate"
          :title="value"
        >{{ value }}</SettingValue>
        <ChevronRight class="size-3.5 shrink-0 opacity-70 rtl:-scale-x-100" />
      </span>
    </span>
    <SettingHint
      v-if="description"
      class="mt-0.5 w-4/5 text-start"
    >{{ description }}</SettingHint>
  </button>
</template>
