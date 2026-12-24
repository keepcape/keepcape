<script setup lang="ts">
import { computed, watch } from 'vue'
import { X } from '@lucide/vue'
import { getExtension } from '@foxycape/core/kernal/common/path'
import { useAdaptiveChrome } from '@/composables'
import { joinHostAssetUrl } from '@/hostContext'
import { useLocale } from '@/i18n'
import { formatProgress } from '@/bookshelf/formatProgress'
import { formatRelativeLastRead, type ContinueReadingPick } from '@/bookshelf/continueReading'
import { formatCatalogCover } from '@/mediaTypes/formatCatalog'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { formatResumeHookTitle } from '@/bookshelf/resumeHook/formatResumeHookTitle'
import type { SegmentSummaryGeneratorContextDeps } from '@/ai/summary/useSegmentSummaryGenerator'
import { useResumeHookStore } from '@/stores/useResumeHookStore'

const props = defineProps<{
  summaryDeps: SegmentSummaryGeneratorContextDeps
  pick: ContinueReadingPick
}>()

const emit = defineEmits<{
  open: []
  detail: []
  close: []
}>()

const { t } = useLocale()
const { isCoarsePointer } = useAdaptiveChrome()
const bookshelf = useBookshelfStore()
const resumeHook = useResumeHookStore()

const resource = computed(() => props.pick.latest)
const title = computed(
  () =>
    resource.value.title?.trim() ||
    resource.value.fileName?.trim() ||
    t('tabs.untitled', 'Untitled'),
)
const coverSrc = computed(() => bookshelf.coverSrc(resource.value))
const defaultCoverSrc = computed(() => {
  const name = resource.value.fileName || resource.value.title || ''
  const extension = (resource.value.extension || getExtension(name, true) || '').toLowerCase()
  return joinHostAssetUrl(formatCatalogCover(extension))
})
const relativeRead = computed(() => {
  const lastRead = resource.value.lastReadDate
  if (!lastRead) {
    return ''
  }
  return formatRelativeLastRead(lastRead, Date.now(), t)
})
const progressText = computed(() => {
  const progress = resource.value.progress
  if (typeof progress === 'number' && Number.isFinite(progress) && progress > 0) {
    return formatProgress(progress)
  }
  return ''
})
const resumeHookItem = computed(() => resumeHook.cardHookItem(resource.value))
const hookText = computed(() => resumeHookItem.value?.hook?.trim() ?? '')
const hookTitle = computed(() => formatResumeHookTitle(resumeHookItem.value, t))
const metaText = computed(() =>
  hookText.value ||
  resumeHookItem.value?.recap?.trim() ||
  [progressText.value, relativeRead.value].filter(Boolean).join(' · '),
)
const showDetail = computed(() => Boolean(hookTitle.value))
const continueLabel = computed(() =>
  t('bookshelf.continueReadingTitle', 'Continue {title}', { title: title.value }),
)

watch(
  () => resource.value.simpleId,
  (simpleId) => {
    void resumeHook.ensure(props.summaryDeps, simpleId)
  },
  { immediate: true },
)
</script>

<template>
  <div
    class="continue-reading-strip relative flex w-max min-w-0 max-w-[min(28rem,100%)] items-center overflow-hidden rounded-full border border-border bg-popover/95 px-2 shadow-[0_8px_24px_rgba(0,0,0,0.14)] backdrop-blur-sm hover:bg-accent"
    data-id="bookshelf-continue-reading"
  >
    <button
      class="absolute inset-0 rounded-full"
      type="button"
      data-id="bookshelf-continue-reading-open"
      :aria-label="continueLabel"
      @click="emit('open')"
    />
    <span class="pointer-events-none relative z-10 flex min-w-0 items-center gap-3 py-2 ps-3 pe-2">
      <img
        class="h-10 w-[33px] shrink-0 rounded object-cover"
        :src="coverSrc || defaultCoverSrc"
        alt=""
        draggable="false"
      >
      <span class="flex min-w-0 flex-col">
        <span class="truncate text-sm font-medium">
          {{ continueLabel }}
        </span>
        <span
          v-if="metaText"
          class="mt-1 w-0 min-w-full truncate text-start text-xs leading-4 text-muted-foreground"
          data-id="bookshelf-continue-reading-meta"
        >
          {{ metaText }}
        </span>
      </span>
    </span>
    <button
      v-if="showDetail"
      class="relative z-10 ms-1 shrink-0 rounded-full p-2 text-xs text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
      :class="isCoarsePointer ? 'min-h-11' : ''"
      type="button"
      data-id="bookshelf-continue-reading-detail"
      @click="emit('detail')"
    >
      {{ t('bookshelf.detail', 'Details') }}
    </button>
    <button
      class="relative z-10 ms-1 inline-flex shrink-0 items-center justify-center rounded-full p-2 text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
      type="button"
      data-id="bookshelf-continue-reading-close"
      :title="t('bookshelf.closeContinueReading', 'Close quick resume card')"
      :aria-label="t('bookshelf.closeContinueReading', 'Close quick resume card')"
      @click="emit('close')"
    >
      <X class="size-4" />
    </button>
  </div>
</template>

<style scoped>
.continue-reading-strip {
  transition: scale 120ms ease-out;
}

.continue-reading-strip:has([data-id='bookshelf-continue-reading-open']:active) {
  scale: 0.95;
}

@media (prefers-reduced-motion: reduce) {
  .continue-reading-strip:has([data-id='bookshelf-continue-reading-open']:active) {
    scale: 1;
  }
}
</style>
