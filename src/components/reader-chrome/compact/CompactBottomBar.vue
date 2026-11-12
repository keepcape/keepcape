<script setup lang="ts">
import { Highlighter, List, Settings, SlidersHorizontal, TextInitial, ZoomIn } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import type { BookTextDirection } from '../textDirection'
withDefaults(defineProps<{
  dir: BookTextDirection
  showToc: boolean
  showMarks: boolean
  showProgress: boolean
  showZoom?: boolean
  showSettings: boolean
  showFormat?: boolean
  showReadingFormat?: boolean
  showSettingsButton?: boolean
  showZoomButton?: boolean
}>(), {
  showReadingFormat: true,
  showSettingsButton: true,
})

const emit = defineEmits<{
  toc: []
  marks: []
  progress: []
  zoom: []
  format: []
  settings: []
}>()

const { t } = useLocale()
</script>

<template>
  <div
    class="reader-compact-bar pointer-events-auto relative flex h-[var(--chrome-bottom-float-safe)] w-full shrink-0 items-center border-t bg-background pb-safe-b pl-[max(0.25rem,var(--safe-l))] pr-[max(0.25rem,var(--safe-r))]"
    :dir="dir"
    data-id="reader-compact-menu"
  >
    <div class="flex min-w-0 flex-1 items-center justify-around">
      <Button
        size="icon"
        :variant="showToc ? 'secondary' : 'ghost'"
        type="button"
        data-id="toggle-toc"
        :title="t('reader.toc', 'Contents')"
        @click="emit('toc')"
      >
        <List />
      </Button>
      <Button
        size="icon"
        :variant="showMarks ? 'secondary' : 'ghost'"
        type="button"
        data-id="toggle-marks"
        :title="t('reader.marks', 'Annotations')"
        @click="emit('marks')"
      >
        <Highlighter />
      </Button>
      <Button
        size="icon"
        :variant="showProgress ? 'secondary' : 'ghost'"
        type="button"
        data-id="toggle-progress"
        :title="t('reader.progress', 'Progress')"
        @click="emit('progress')"
      >
        <SlidersHorizontal />
      </Button>
      <Button
        v-if="showZoomButton"
        size="icon"
        :variant="showZoom ? 'secondary' : 'ghost'"
        type="button"
        data-id="toggle-zoom"
        :title="t('reader.zoom', 'Zoom')"
        @click="emit('zoom')"
      >
        <ZoomIn />
      </Button>
      <Button
        v-if="showReadingFormat"
        size="icon"
        :variant="showFormat ? 'secondary' : 'ghost'"
        type="button"
        data-id="toggle-format"
        :title="t('reader.readingFormat', 'Reading format')"
        @click="emit('format')"
      >
        <TextInitial />
      </Button>
      <Button
        v-if="showSettingsButton"
        size="icon"
        :variant="showSettings ? 'secondary' : 'ghost'"
        type="button"
        data-id="toggle-settings"
        :title="t('reader.settings', 'Settings')"
        @click="emit('settings')"
      >
        <Settings />
      </Button>
    </div>
  </div>
</template>
