<script setup lang="ts">
import { Languages } from '@lucide/vue'
import { useLocale } from '@/i18n'
import type { TranslationDisplayMode } from '@/fulltext-translate'
import BusyRing from './BusyRing.vue'
import ChapterTitleLabel from './ChapterTitleLabel.vue'
defineProps<{
  title: string
  translatedTitle?: string
  fulltextEnabled?: boolean
  displayMode?: TranslationDisplayMode
  isTranslating?: boolean
}>()

const { t } = useLocale()
</script>

<template>
  <div
    class="pointer-events-none flex h-[calc(var(--chrome-top-compact)+var(--content-safe-t))] min-w-0 w-full items-center overflow-hidden pt-content-safe-t ps-[max(2.5rem,var(--safe-l))] pe-[var(--safe-r)] text-xs text-muted-foreground"
    data-id="reader-title-bar"
    :style="{ background: 'var(--content-background)' }"
  >
    <ChapterTitleLabel
      class="min-w-0 flex-1"
      :title="title || ' '"
      :translated-title="translatedTitle"
      :fulltext-enabled="fulltextEnabled"
      :display-mode="displayMode"
    />
    <div class="flex w-10 shrink-0 items-center justify-center">
      <div
        v-if="isTranslating"
        class="relative flex size-7 items-center justify-center text-foreground"
        :title="t('reader.fulltextTranslatingChapter', 'Translating this chapter…')"
      >
        <Languages
          class="size-3.5"
          :stroke-width="1.5"
        />
        <BusyRing :active="true" />
      </div>
    </div>
  </div>
</template>
