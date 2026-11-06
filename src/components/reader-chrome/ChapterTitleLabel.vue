<script setup lang="ts">
import { computed } from 'vue'
import type { TranslationDisplayMode } from '@/fulltext-translate'

const props = defineProps<{
  title: string
  translatedTitle?: string
  fulltextEnabled?: boolean
  displayMode?: TranslationDisplayMode
}>()

const resolvedTranslated = computed(() => {
  if (!props.fulltextEnabled) {
    return ''
  }
  return props.translatedTitle?.trim() || ''
})

const primaryTitle = computed(() => {
  if (resolvedTranslated.value && props.displayMode === 'only-translation') {
    return resolvedTranslated.value
  }
  return props.title
})

const comparisonTitle = computed(() => {
  if (!resolvedTranslated.value || props.displayMode === 'only-translation') {
    return ''
  }
  return resolvedTranslated.value
})

const titleHint = computed(() =>
  comparisonTitle.value
    ? `${primaryTitle.value}\n${comparisonTitle.value}`
    : primaryTitle.value,
)
</script>

<template>
  <div
    class="flex min-w-0 w-full max-w-full flex-col justify-center overflow-hidden text-center"
    :title="titleHint"
  >
    <div class="min-w-0 w-full truncate leading-tight">
      {{ primaryTitle }}
    </div>
    <div
      v-if="comparisonTitle"
      class="min-w-0 w-full truncate text-xs leading-tight text-muted-foreground/70"
    >
      {{ comparisonTitle }}
    </div>
  </div>
</template>
