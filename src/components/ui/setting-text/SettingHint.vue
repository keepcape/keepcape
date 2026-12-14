<script setup lang="ts">
import type { ClassValue } from 'clsx'
import { cn } from '@/lib/utils'

const props = defineProps<{
  class?: ClassValue
}>()
</script>

<template>
  <span :class="cn('text-xs text-muted-foreground/80', props.class)">
    <slot />
  </span>
</template>
