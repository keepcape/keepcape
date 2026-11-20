<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowLeft, MoreHorizontal } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useAdaptiveChrome, useAppWindowControls } from '@/composables'
import { useLocale } from '@/i18n'
import type { TranslationDisplayMode } from '@/fulltext-translate'
import type { BookTextDirection } from '../textDirection'
import AppWindowCaptionInset from '@/window/AppWindowCaptionInset.vue'
import ChapterTitleLabel from '../ChapterTitleLabel.vue'
import SidebarToggleIcon from '../SidebarToggleIcon.vue'
import { useWindowDrag } from '@/window/windowDrag'

defineProps<{
  title: string
  translatedTitle?: string
  fulltextEnabled?: boolean
  fulltextDisplayMode?: TranslationDisplayMode
  isSidebarOpen: boolean
  isCaptionColumn?: boolean
  moreOpen: boolean
  isCloseClickGuarded?: boolean
  toolsDir: BookTextDirection
}>()

const emit = defineEmits<{
  sidebar: []
  more: []
  close: []
}>()

const moreTriggerEl = ref<HTMLElement | null>(null)
defineExpose({ moreTriggerEl })

const { t } = useLocale()
const { captionSide } = useAppWindowControls()
const { isCoarsePointer, layoutSize } = useAdaptiveChrome()
const { noDragAttrs } = useWindowDrag()
const showSidebarToggle = computed(() => layoutSize.value !== 'compact' || !isCoarsePointer.value)
</script>

<template>
  <div
    class="reader-compact-header pointer-events-auto relative flex h-[var(--chrome-top-float-safe)] min-w-0 w-full shrink-0 items-center gap-1 border-b bg-background pt-safe-t pl-[max(0.25rem,var(--safe-l))] pr-[max(0.25rem,var(--safe-r))]"
    data-id="reader-compact-header"
    :dir="captionSide === 'right' ? 'rtl' : 'ltr'"
  >
    <AppWindowCaptionInset :visible="isCaptionColumn" />
    <Button
      size="icon"
      variant="ghost"
      type="button"
      data-id="reader-compact-back"
      v-bind="noDragAttrs"
      :class="isCloseClickGuarded ? 'pointer-events-none' : ''"
      :title="t('reader.back', 'Back')"
      :aria-label="t('reader.back', 'Back')"
      @click="emit('close')"
    >
      <ArrowLeft class="size-4 stroke-[1.5] rtl:-scale-x-100" />
    </Button>
    <div
      class="flex min-w-0 flex-1 items-center gap-1"
      :dir="toolsDir"
    >
      <Button
        v-if="showSidebarToggle"
        size="icon"
        :variant="isSidebarOpen ? 'secondary' : 'ghost'"
        v-bind="noDragAttrs"
        type="button"
        data-id="toggle-sidebar"
        :title="isSidebarOpen ? t('tabs.hideSidebar', 'Hide sidebar') : t('tabs.showSidebar', 'Show sidebar')"
        :aria-expanded="isSidebarOpen"
        @click="emit('sidebar')"
      >
        <SidebarToggleIcon :is-expanded="isSidebarOpen" />
      </Button>
      <ChapterTitleLabel
        class="min-w-0 flex-1 px-2 text-sm text-foreground"
        :title="title"
        :translated-title="translatedTitle"
        :fulltext-enabled="fulltextEnabled"
        :display-mode="fulltextDisplayMode"
      />
      <div
        ref="moreTriggerEl"
        class="relative"
        :dir="toolsDir"
        data-id="reader-compact-more"
      >
        <Button
          size="icon"
          :variant="moreOpen ? 'secondary' : 'ghost'"
          v-bind="noDragAttrs"
          type="button"
          :title="t('reader.more', 'More')"
          @click="emit('more')"
        >
          <MoreHorizontal />
        </Button>
        <slot />
      </div>
    </div>
  </div>
</template>
