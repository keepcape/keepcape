<script setup lang="ts">
import type { ClassValue } from 'clsx'
import { cn } from '@/lib/utils'

const props = defineProps<{
  class?: ClassValue
}>()
</script>

<template>
  <span :class="cn('setting-value text-sm text-muted-foreground', props.class)">
    <slot />
  </span>
</template>
