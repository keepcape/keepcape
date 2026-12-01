<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useLocale } from '@/i18n'

const props = defineProps<{
  total?: number
  index?: number
  text?: string
}>()

const { t } = useLocale()
const isShown = ref(false)
const revealDelayMs = 500
let revealTimer = 0

onMounted(() => {
  revealTimer = window.setTimeout(() => {
    isShown.value = true
  }, revealDelayMs)
})

onBeforeUnmount(() => {
  window.clearTimeout(revealTimer)
})

const title = computed(() => {
  const total = props.total ?? 0
  if (total <= 0) {
    return t('reader.ttsExtractingWait', 'Preparing text...')
  }
  return t('reader.ttsExtracting', 'Preparing text {index} / {total}...', {
    index: (props.index ?? 0) + 1,
    total,
  })
})

const preview = computed(() => {
  const text = (props.text ?? '').replace(/\s+/g, ' ').trim()
  if (!text) {
    return ''
  }
  return text.length > 100 ? `${text.slice(0, 100)}…` : text
})
</script>

<template>
  <div
    class="absolute inset-0 z-40 flex items-center justify-center transition-opacity duration-500"
    :class="isShown ? 'opacity-100' : 'opacity-0 pointer-events-none'"
    data-id="tts-extract-layer"
    data-reader-overlay
  >
    <div class="absolute inset-0 bg-black/20" />
    <div class="relative z-10 mx-6 w-full max-w-xs rounded-xl border border-border bg-card px-4 py-3 text-center shadow-lg min-h-22">
      <div class="text-sm font-medium">
        {{ title }}
      </div>
      <div
        v-if="preview"
        class="mt-1 line-clamp-2 text-xs leading-4 text-muted-foreground"
      >
        {{ preview }}
      </div>
    </div>
  </div>
</template>
