<script setup lang="ts">
import { cn } from '@/lib/utils'

withDefaults(
  defineProps<{
    side?: 'start' | 'end'
  }>(),
  {
    side: 'start',
  },
)
</script>

<template>
  <div
    :class="
      cn(
        'flex h-full min-h-0 flex-col pt-safe-t pb-safe-b',
        side === 'start' ? 'ps-safe-l' : 'pe-safe-r',
      )
    "
  >
    <slot />
  </div>
</template>
