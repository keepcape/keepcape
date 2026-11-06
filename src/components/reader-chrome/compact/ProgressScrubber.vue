<script setup lang="ts">
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import type { BookTextDirection } from '../textDirection'

const props = defineProps<{
  percent: number
  chapterLabel: string
  textDirection?: BookTextDirection
  dense?: boolean
}>()

const emit = defineEmits<{
  seek: [percent: number]
  chapter: [direction: 'previous' | 'next']
}>()

const { t } = useLocale()
const percent = ref(props.percent)
const isDragging = ref(false)
const isSeeking = ref(false)

watch(
  () => props.percent,
  (value) => {
    if (isDragging.value || isSeeking.value) {
      return
    }
    percent.value = value
  },
)

const onInput = (event: Event) => {
  const value = Number((event.target as HTMLInputElement).value)
  if (Number.isFinite(value)) {
    percent.value = value
  }
}

const onDragStart = () => {
  isDragging.value = true
}

const onDragEnd = () => {
  if (!isDragging.value) {
    return
  }
  isDragging.value = false
  isSeeking.value = true
  const next = Math.min(100, Math.max(0, percent.value))
  percent.value = next
  emit('seek', next)
  isSeeking.value = false
}

const sliderP = computed(() => String(Math.min(1, Math.max(0, percent.value / 100))))
const displayLabel = computed(() => {
  const label = `${percent.value.toFixed(2)}%`
  if (props.chapterLabel) {
    return `${label} · ${props.chapterLabel}`
  }
  return label
})
</script>
<template>
  <div
    class="reader-progress-scrubber pointer-events-auto absolute inset-x-0 z-40 border-t bg-card px-2 py-3"
    :style="{ bottom: '0px' }"
    data-id="reader-progress-scrubber"
    data-no-sheet-drag
  >
    <div
      class="flex items-center justify-center text-muted-foreground/75"
      :class="dense ? 'min-h-11 text-sm' : 'mb-1 min-h-6 text-xs'"
    >
      <span>{{ displayLabel }}</span>
      <slot name="extra" />
    </div>
    <div
      class="flex items-center gap-1"
      :dir="textDirection"
    >
      <Button
        size="icon"
        variant="ghost"
        type="button"
        :title="t('reader.previousChapter', 'Previous chapter')"
        @click="emit('chapter', 'previous')"
      >
        <ChevronLeft class="rtl:-scale-x-100" />
      </Button>
      <div
        class="setting-slider-track relative min-w-0 flex-1 py-1"
        :style="{ '--slider-p': sliderP }"
      >
        <div class="relative h-3.5">
          <span class="setting-slider-rail pointer-events-none absolute top-1/2 z-0 h-1 -translate-y-1/2 rounded-full" />
          <span class="setting-slider-fill pointer-events-none absolute top-1/2 z-0 h-1 -translate-y-1/2 rounded-full" />
          <input
            class="setting-slider absolute inset-0 z-[1] w-full"
            type="range"
            min="0"
            max="100"
            step="0.1"
            :value="percent"
            :aria-label="t('reader.progress', 'Progress')"
            @pointerdown="onDragStart"
            @pointercancel="isDragging = false"
            @pointerup="onDragEnd"
            @change="onDragEnd"
            @input="onInput"
          >
        </div>
      </div>
      <Button
        size="icon"
        variant="ghost"
        type="button"
        :title="t('reader.nextChapter', 'Next chapter')"
        @click="emit('chapter', 'next')"
      >
        <ChevronRight class="rtl:-scale-x-100" />
      </Button>
    </div>
  </div>
</template>

<style scoped>
.setting-slider-track {
  --thumb-size: 14px;
  --slider-fill: color-mix(in oklch, var(--primary) 46%, var(--border));
  --slider-rail: color-mix(in oklch, var(--muted-foreground) 18%, transparent);
  --slider-thumb: color-mix(in oklch, var(--primary) 55%, var(--muted-foreground));
  --slider-fill-stop: calc(var(--slider-p) * (100% - var(--thumb-size)) + var(--thumb-size) / 2);
}

.setting-slider-rail {
  left: 0;
  right: 0;
  background: var(--slider-rail);
}

.setting-slider-fill {
  left: 0;
  right: auto;
  width: var(--slider-fill-stop);
  background: var(--slider-fill);
}

[dir='rtl'] .setting-slider-track .setting-slider-fill {
  left: auto;
  right: 0;
  width: var(--slider-fill-stop);
}

.setting-slider {
  -webkit-appearance: none;
  appearance: none;
  height: var(--thumb-size);
  margin: 0;
  background: transparent;
  cursor: pointer;
}

.setting-slider::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 999px;
  background: transparent;
}

.setting-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  box-sizing: border-box;
  width: var(--thumb-size);
  height: var(--thumb-size);
  margin-top: -5px;
  border: 0;
  border-radius: 999px;
  background: var(--slider-thumb);
}

.setting-slider::-moz-range-track {
  height: 4px;
  border: none;
  border-radius: 999px;
  background: transparent;
}

.setting-slider::-moz-range-thumb {
  box-sizing: border-box;
  width: var(--thumb-size);
  height: var(--thumb-size);
  border: 0;
  border-radius: 999px;
  background: var(--slider-thumb);
}
</style>
