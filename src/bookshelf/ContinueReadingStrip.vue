<script setup lang="ts">
import { computed, watch } from 'vue'
import { X } from '@lucide/vue'
import { getExtension } from '@foxycape/core/kernal/common/path'
import { useAdaptiveChrome } from '@/composables'
import { joinHostAssetUrl } from '@/hostContext'
import { useLocale } from '@/i18n'
import { formatProgress } from './formatProgress'
import { formatRelativeLastRead, type ContinueReadingPick } from './continueReading'
import { defaultCoverPath } from './defaultCover'
import { useBookshelfStore } from './useBookshelfStore'
import { formatResumeHookTitle } from './resumeHook/formatResumeHookTitle'
import { useResumeHookStore } from './resumeHook/useResumeHookStore'

const props = defineProps<{
  pick: ContinueReadingPick
}>()

const emit = defineEmits<{
  open: []
  detail: []
  hook: []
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
  return joinHostAssetUrl(defaultCoverPath(extension))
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
const canOpenHook = computed(() => Boolean(hookText.value || resumeHookItem.value?.recap?.trim()))
const hookTitle = computed(() => formatResumeHookTitle(resumeHookItem.value, t))
const metaText = computed(() =>
  hookText.value ||
  resumeHookItem.value?.recap?.trim() ||
  [progressText.value, relativeRead.value].filter(Boolean).join(' · '),
)
const showDetail = computed(() => Boolean(hookTitle.value))

watch(
  () => resource.value.simpleId,
  (simpleId) => {
    void resumeHook.ensure(simpleId)
  },
  { immediate: true },
)
</script>

<template>
  <div
    class="flex w-max max-w-[min(28rem,100%)] items-center rounded-full border border-border bg-popover/95 py-2 ps-3 pe-3 shadow-[0_8px_24px_rgba(0,0,0,0.14)] backdrop-blur-sm"
    data-id="bookshelf-continue-reading"
  >
    <button
      class="flex min-w-0 items-center gap-3 rounded-full px-2 py-1 text-start hover:bg-accent"
      type="button"
      data-id="bookshelf-continue-reading-open"
      @click="emit('open')"
    >
      <img
        class="h-10 w-[33px] shrink-0 rounded object-cover"
        :src="coverSrc || defaultCoverSrc"
        alt=""
        draggable="false"
      >
      <span class="min-w-0">
        <span class="block truncate text-sm font-medium">
          {{ t('bookshelf.continueReadingTitle', 'Continue {title}', { title }) }}
        </span>
        <button
          v-if="metaText"
          type="button"
          class="mt-1 block w-full text-start text-xs leading-4 text-muted-foreground"
          :class="canOpenHook ? 'line-clamp-2 underline-offset-2 hover:underline' : 'truncate'"
          :data-id="canOpenHook ? 'bookshelf-continue-reading-hook' : 'bookshelf-continue-reading-meta'"
          @click.stop="canOpenHook ? emit('hook') : undefined"
        >
          {{ metaText }}
        </button>
      </span>
    </button>
    <button
      v-if="showDetail"
      class="ms-1 shrink-0 rounded-full p-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
      :class="isCoarsePointer ? 'min-h-11' : ''"
      type="button"
      data-id="bookshelf-continue-reading-detail"
      @click="emit('detail')"
    >
      {{ t('bookshelf.detail', 'Details') }}
    </button>
    <button
      class="inline-flex items-center justify-center ms-1 shrink-0 rounded-full p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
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
