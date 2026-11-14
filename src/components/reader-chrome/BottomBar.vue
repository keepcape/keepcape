<script setup lang="ts">
import { FOOTER_BAR_PX } from './constants'

defineProps<{
  progressText: string
  pagesText?: string
  pageCountText?: string
}>()
</script>

<template>
  <div
    class="pointer-events-none flex items-center justify-end gap-3 px-6 pb-content-safe-b text-xs text-muted-foreground/75"
    data-id="reader-bottom-bar"
    :style="{ height: `calc(${FOOTER_BAR_PX}px + var(--content-safe-b))`, background: 'var(--content-background)' }"
  >
    <span v-if="pagesText">{{ pagesText }}</span>
    <span v-if="pageCountText" class="tabular-nums">{{ pageCountText }}</span>
    <span>{{ progressText }}</span>
  </div>
</template>
