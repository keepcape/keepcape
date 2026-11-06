<script setup lang="ts">
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import type { ChatPreprocessState } from '@/ai/chat'

const props = defineProps<{
  state: ChatPreprocessState
}>()

const emit = defineEmits<{
  cancel: []
}>()

const { t } = useLocale()

const visible = computed(() => props.state.phase === 'extract' || props.state.phase === 'summarize')

const title = computed(() =>
  t('reader.aiPrepareTitle', 'Getting to know this book so later questions are more accurate'),
)

const progress = computed(() => {
  if (props.state.phase === 'summarize') {
    const percent = Math.round((props.state.progress ?? 0) * 100)
    return t('reader.aiPrepareProgressPercent', 'Analysis progress {percent}%', { percent })
  }
  if (props.state.phase !== 'extract') {
    return ''
  }
  const index = (props.state.index ?? 0) + 1
  const total = props.state.total ?? 1
  return t('reader.aiPrepareProgressCount', 'Analysis progress {index} / {total}', { index, total })
})

const detail = computed(() => {
  const text = props.state.phase === 'extract' ? props.state.text : ''
  if (text) {
    return text.length > 100 ? `${text.slice(0, 100)}…` : text
  }
  return t('reader.aiPrepareHint', 'This only happens once')
})
</script>

<template>
  <div
    v-if="visible"
    class="absolute inset-0 z-30 flex items-center justify-center"
    data-reader-overlay
  >
    <div class="absolute inset-0 bg-black/20" />
    <div class="relative z-10 mx-6 w-72 rounded-xl border border-border bg-card px-4 pt-3 pb-2 text-sm shadow-lg">
      <div class="line-clamp-2 h-10 font-medium leading-5">{{ title }}</div>
      <div class="mt-1 h-4 truncate text-xs leading-4 text-muted-foreground">{{ progress }}</div>
      <div class="mt-1 line-clamp-2 h-8 text-xs leading-4 text-muted-foreground">{{ detail }}</div>
      <div class="mt-1 flex justify-end">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          class="text-muted-foreground"
          @click="emit('cancel')"
        >
          {{ t('reader.cancel', 'Cancel') }}
        </Button>
      </div>
    </div>
  </div>
</template>
