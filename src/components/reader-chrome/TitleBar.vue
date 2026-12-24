<script setup lang="ts">
import { getHostContext, hasHostContext } from '@/hostContext'
import { computed } from 'vue'
import { Languages } from '@lucide/vue'
import { useLocale } from '@/i18n'
import { useAppWindowControls } from '@/composables'
import type { TranslationDisplayMode } from '@/fulltext-translate'
import { useUiTextDirection } from './textDirection'
import BusyRing from '@/components/ui/BusyRing.vue'
import ChapterTitleLabel from './ChapterTitleLabel.vue'

const props = defineProps<{
  title: string
  translatedTitle?: string
  fulltextEnabled?: boolean
  displayMode?: TranslationDisplayMode
  isTranslating?: boolean
  reserveCaption?: boolean
}>()

const { t } = useLocale()
const uiDir = useUiTextDirection()
const { needsCaptionInset, captionSide } = useAppWindowControls(
  hasHostContext()
    ? { appWindow: getHostContext().appWindow, device: getHostContext().device }
    : undefined,
)
const reserveOnLeft = computed(
  () => props.reserveCaption === true && needsCaptionInset.value && captionSide.value !== 'right',
)
const reserveOnRight = computed(
  () => props.reserveCaption === true && needsCaptionInset.value && captionSide.value === 'right',
)
</script>

<template>
  <div
    class="pointer-events-none flex h-[calc(var(--chrome-top-compact)+var(--safe-t))] min-w-0 w-full items-center overflow-hidden pt-safe-t text-xs text-muted-foreground"
    :class="[
      reserveOnLeft
        ? 'pl-[max(2.5rem,var(--safe-l),var(--safe-r))]'
        : 'pl-[max(1rem,var(--safe-l),var(--safe-r))]',
      reserveOnRight
        ? 'pr-[max(2.5rem,var(--safe-l),var(--safe-r))]'
        : 'pr-[max(1rem,var(--safe-l),var(--safe-r))]',
    ]"
    data-id="reader-title-bar"
    :dir="uiDir"
    :style="{ background: 'var(--content-background)' }"
  >
    <ChapterTitleLabel
      class="min-w-0 flex-1"
      :title="title || ' '"
      :translated-title="translatedTitle"
      :fulltext-enabled="fulltextEnabled"
      :display-mode="displayMode"
    />
    <div
      v-if="isTranslating"
      class="flex w-10 shrink-0 items-center justify-center"
    >
      <div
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
