<script setup lang="ts">
import { shelfPorts } from '@/components/bookshelf/shelfPorts'
import { computed, ref, watch } from 'vue'
import { Sparkles, BookOpen, ChevronDown, Clock, FlagTriangleLeft, Gauge, Image, LoaderCircle, Pencil, RefreshCw, Trash2 } from '@lucide/vue'
import { formatFileSize } from '@foxycape/core/kernal/common/data'
import { getExtension } from '@foxycape/core/kernal/common/path'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { asBookSyncScope } from '@/cloud/bookSyncScope'
import { Button } from '@/components/ui/button'
import { useAdaptiveChrome, useDisplayDate, useHistoryLayer } from '@/composables'
import { getHostContext, hasHostContext, joinHostAssetUrl } from '@/hostContext'
import { useCurrentUser } from '@/components/user/useCurrentUser'
import { useLocale } from '@/i18n'
import { formatLocaleDate } from '@/lib/formatDisplayDate'
import { DomNotifier } from '@/notifier/DomNotifier'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar.ts'
import { usableBookTitle } from '@/resource'
import { formatCatalogCover } from '@/mediaTypes/formatCatalog'
import { hasStartedReading } from '@/bookshelf/continueReading'
import { formatProgress } from '@/bookshelf/formatProgress'
import { formatReadingDuration } from '@/bookshelf/formatReadingDuration'
import {
  formatResourceExtension,
  formatResourceSize,
  pickResourceText,
  resourceSourceLabel,
} from '@/bookshelf/resourceListMeta'
import MarkAsMenuContent from './MarkAsMenuContent.vue'
import { hasOfficialCloudFile, isUnsyncedResource } from '@/bookshelf/syncStatus'
import {
  hasUsefulAiMetadata,
  resolveAiMetadataFailNotice,
  resolveAiMetadataStatusKind,
} from '@/bookshelf/aiMetadata/aiMetadata'
import {
  ALL_FOLDER_ID,
  UNCATEGORIZED_FOLDER_ID,
  resourceKey,
  type BookshelfItem,
  type DocumentMetadata,
  type ManualReadStatus,
  type RecommendedBook,
  type Resource,
  type ResourceDetailEditType,
} from '@/bookshelf/types'
import { useWorkspaceStore } from '@/stores'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import type { SegmentSummaryGeneratorContextDeps } from '@/ai/summary/useSegmentSummaryGenerator'
import { useResumeHookStore } from '@/stores/useResumeHookStore'

const props = defineProps<{
  summaryDeps: SegmentSummaryGeneratorContextDeps
  resource: BookshelfItem
}>()

const emit = defineEmits<{
  open: []
  edit: []
  move: []
  editDetail: [type: ResourceDetailEditType]
  delete: []
  confirmNoSync: []
}>()

const { t, language } = useLocale()
const { isCoarsePointer } = useAdaptiveChrome()
const bookshelf = useBookshelfStore()
const workspace = useWorkspaceStore()
const resumeHook = useResumeHookStore()
const notifier = new DomNotifier()
const fullResource = ref<Resource | null>(null)
const isManualRetry = ref(false)
const sawRunningJob = ref(false)
const isMarkOpen = ref(false)
const isEnrichMenuOpen = ref(false)
const isCoverBusy = ref(false)
const coverInputRef = ref<HTMLInputElement | null>(null)
let loadSeq = 0

useHistoryLayer(isMarkOpen, () => {
  isMarkOpen.value = false
})

useHistoryLayer(isEnrichMenuOpen, () => {
  isEnrichMenuOpen.value = false
})

const loadFull = async () => {
  const seq = ++loadSeq
  const full = (await bookshelf.loadFullResource(shelfPorts(), props.resource)) ?? null
  if (seq !== loadSeq) {
    return
  }
  fullResource.value = full
}

watch(
  () => [
    props.resource.id,
    props.resource.simpleId,
    props.resource.updateDate,
    props.resource.title,
    props.resource.author,
    props.resource.abstract,
    props.resource.folderId,
  ],
  async (next, prev) => {
    const identityChanged = !prev || next[0] !== prev[0] || next[1] !== prev[1]
    if (identityChanged && prev) {
      isManualRetry.value = false
      sawRunningJob.value = false
    }
    bookshelf.prepareCover(shelfPorts(), props.resource)
    await loadFull()
    if (identityChanged && fullResource.value) {
      void bookshelf.maybeStartAiMetadataExtract(shelfPorts(), props.summaryDeps, fullResource.value)
    }
  },
  { immediate: true },
)

const currentJob = computed(() => {
  const job = bookshelf.aiMetadataJob
  if (!job || job.key !== resourceKey(props.resource)) {
    return null
  }
  return job
})

const isEnriching = computed(
  () => currentJob.value?.phase === 'reading' || currentJob.value?.phase === 'enriching' || currentJob.value?.phase === 'saving',
)

const hasSucceededEnrich = computed(() => hasUsefulAiMetadata(fullResource.value?.aiMetadata))

const enrichStatusKind = computed(() =>
  resolveAiMetadataStatusKind({
    isEnriching: isEnriching.value,
    hasUsefulAiMetadata: hasSucceededEnrich.value,
    jobFailed: currentJob.value?.phase === 'failed',
    needsModel: currentJob.value?.phase === 'needsModel',
    errorCount: fullResource.value?.aiExtractErrorCount ?? 0,
  }),
)

const enrichStatusTitle = computed(() => {
  if (enrichStatusKind.value === 'running') {
    return t('bookshelf.stopEnrich', 'Stop')
  }
  if (enrichStatusKind.value === 'failed') {
    return t('bookshelf.retryEnrich', 'Retry')
  }
  if (hasSucceededEnrich.value) {
    return t('bookshelf.regenerateEnrich', 'Regenerate')
  }
  return t('bookshelf.enrichDetails', 'Generate synopsis')
})

const startReading = () => {
  emit('open')
}

const readingCtaText = computed(() =>
  hasStartedReading({
    progress: props.resource.progress ?? fullResource.value?.progress,
    lastReadDate: props.resource.lastReadDate ?? fullResource.value?.lastReadDate,
  })
    ? t('bookshelf.continueReading', 'Continue reading')
    : t('bookshelf.startReading', 'Start reading'),
)
const resumeHookText = computed(() =>
  resumeHook.visibleHook(
    props.resource.simpleId,
    props.resource.lastReadDate ?? fullResource.value?.lastReadDate,
  ),
)
const resumeRecap = computed(() => resumeHookText.value?.recap?.trim() ?? '')
const resumeNext = computed(() => resumeHookText.value?.hook?.trim() ?? '')
const hasResumeHook = computed(() => Boolean(resumeRecap.value || resumeNext.value))

watch(
  () => props.resource.simpleId,
  (simpleId) => {
    void resumeHook.ensure(props.summaryDeps, simpleId)
  },
  { immediate: true },
)

const notifyEnrichFailure = (phase: string) => {
  const kind = currentJob.value?.errorKind ?? (phase === 'needsModel' ? 'no-model' : 'failed')
  if (kind === 'need-login' || kind === 'no-token') {
    workspace.openAiAccessChoice(
      { mode: kind === 'no-token' ? 'quota' : 'need-login' },
      () => hasHostContext() && getHostContext().services.userSession.isLoggedIn(),
    )
    return
  }
  const notice = resolveAiMetadataFailNotice({
    kind,
    message: currentJob.value?.errorMessage,
  })
  notifier.error(notice.key ? t(notice.key, notice.fallback) : notice.fallback, {
    duration: 5000,
  })
}

watch(
  () => currentJob.value?.phase ?? null,
  (phase, prevPhase) => {
    if (phase === 'reading' || phase === 'enriching' || phase === 'saving') {
      sawRunningJob.value = true
      return
    }
    if (phase === 'failed' || phase === 'needsModel') {
      if (currentJob.value?.reportError || isManualRetry.value) {
        notifyEnrichFailure(phase)
      }
      isManualRetry.value = false
      sawRunningJob.value = false
      void loadFull()
      return
    }
    if (phase == null) {
      const finishedRunning =
        sawRunningJob.value ||
        prevPhase === 'reading' ||
        prevPhase === 'enriching' ||
        prevPhase === 'saving'
      isManualRetry.value = false
      sawRunningJob.value = false
      if (finishedRunning) {
        void loadFull()
      }
    }
  },
)

const onEnrichStatusClick = () => {
  if (enrichStatusKind.value === 'running') {
    isManualRetry.value = false
    sawRunningJob.value = false
    bookshelf.stopAiMetadataExtract()
    return
  }
  if (fullResource.value) {
    isManualRetry.value = true
    void bookshelf.retryAiMetadataExtract(shelfPorts(), props.summaryDeps, fullResource.value)
  }
}

const onOpenEnrichSettings = () => {
  isEnrichMenuOpen.value = false
  bookshelf.openAutoEnrichSettings()
}

const pickMetaText = (field: keyof DocumentMetadata) => {
  const full = fullResource.value
  if (full) {
    const manual = full[field]
    if (typeof manual === 'string' && manual.trim()) {
      return manual.trim()
    }
    const ai = full.aiMetadata?.[field]
    if (typeof ai === 'string' && ai.trim()) {
      return ai.trim()
    }
  }
  if (field === 'author' || field === 'publisher' || field === 'issueDate' || field === 'abstract') {
    return pickResourceText(props.resource, field)
  }
  const fallback = props.resource[field as keyof BookshelfItem]
  return typeof fallback === 'string' ? fallback.trim() : ''
}

const displayTitle = computed(
  () =>
    usableBookTitle(pickMetaText('title')) ||
    usableBookTitle(props.resource.title) ||
    props.resource.fileName?.trim() ||
    t('tabs.untitled', 'Untitled'),
)
const authorText = computed(() => pickMetaText('author'))
const publisherText = computed(() => pickMetaText('publisher'))
const sizeText = computed(() => formatResourceSize(props.resource.size ?? fullResource.value?.size))
const sourceText = computed(() => resourceSourceLabel(props.resource.from ?? fullResource.value?.from, t))
const extensionText = computed(() => formatResourceExtension(fullResource.value ?? props.resource))
const durationText = computed(() =>
  formatReadingDuration(props.resource.duration ?? fullResource.value?.duration ?? 0, t),
)
const progressText = computed(() => formatProgress(props.resource.progress ?? fullResource.value?.progress))
const fileName = computed(() => (fullResource.value?.fileName || props.resource.fileName || '').trim())
const showFileNameRow = computed(() => {
  const title = usableBookTitle(pickMetaText('title')) || usableBookTitle(props.resource.title)
  return !!(title && fileName.value && title !== fileName.value)
})
const lastRead = useDisplayDate(() => {
  const value = props.resource.lastReadDate ?? fullResource.value?.lastReadDate
  return value ? value : undefined
})
const issueDateText = computed(() => {
  const raw = pickMetaText('issueDate')
  return raw ? formatLocaleDate(raw, language.value) : ''
})
const folderTitle = computed(() => {
  const id = props.resource.folderId ?? fullResource.value?.folderId
  if (!id || id === ALL_FOLDER_ID) {
    return ''
  }
  if (id === UNCATEGORIZED_FOLDER_ID) {
    return t('bookshelf.folderUncategorized', 'Uncategorized')
  }
  return bookshelf.folders.find((folder) => folder.id === id)?.name?.trim() ?? ''
})
const mergedTags = computed(() => {
  const set = new Set<string>()
  const full = fullResource.value
  for (const tag of full?.tags ?? []) {
    if (tag?.trim()) {
      set.add(tag.trim())
    }
  }
  for (const tag of full?.aiMetadata?.tags ?? []) {
    if (tag?.trim()) {
      set.add(tag.trim())
    }
  }
  return [...set]
})
const abstractText = computed(() => pickMetaText('abstract'))
const additionalInfo = computed(() => pickMetaText('additionalInfo'))
const authorInfoText = computed(() => pickMetaText('authorInfo'))
const backgroundInfoText = computed(() => pickMetaText('backgroundInfo'))
const recommendedBooks = computed((): RecommendedBook[] => {
  const full = fullResource.value
  const raw = full?.recommendedBooks ?? full?.aiMetadata?.recommendedBooks
  if (!raw?.length) {
    return []
  }
  return raw.filter((book) => book && (book.title?.trim() || book.author?.trim() || book.introduction?.trim()))
})
const coverSrc = computed(() => bookshelf.coverSrc(props.resource))
const currentUser = useCurrentUser(() =>
  hasHostContext() ? getHostContext().services.userSession : undefined,
)
const bookSyncScope = computed(() => asBookSyncScope(currentUser.value?.bookSyncScope))
const syncSource = computed(() => ({
  fileSynced: props.resource.fileSynced,
  allowSync: props.resource.allowSync,
}))
const isUnsynced = computed(() => isUnsyncedResource(syncSource.value, bookSyncScope.value))
const syncBadgeText = computed(() =>
  isUnsynced.value ? t('bookshelf.unsynced', 'Unsynced') : t('bookshelf.synced', 'Synced'),
)
const markResources = computed(() => [props.resource])

const onPickCover = () => {
  coverInputRef.value?.click()
}

const onCoverFile = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) {
    return
  }
  isCoverBusy.value = true
  try {
    const ok = await bookshelf.setCustomCover(shelfPorts(), props.resource, file)
    if (!ok) {
      notifier.error(t('bookshelf.coverTypeError', 'Only jpg, png, and bmp are supported'))
    }
  } finally {
    isCoverBusy.value = false
  }
}

const onMarkReadStatus = async (status: ManualReadStatus) => {
  isMarkOpen.value = false
  await bookshelf.setResourceManualReadStatus(shelfPorts(), props.resource, status)
}

const onSetAllowSync = async (allowSync: boolean) => {
  isMarkOpen.value = false
  const result = await bookshelf.setResourceAllowSync(shelfPorts(), props.resource, allowSync)
  if (!result.ok) {
    notifier.error(t('bookshelf.doNotSyncFailed', 'Could not remove the cloud file. Please try again.'))
    return
  }
  if (result.freedBytes > 0) {
    notifier.success(t(
      'bookshelf.doNotSyncFreed',
      'Stopped syncing and freed {size}',
      { size: formatFileSize(result.freedBytes) },
    ))
  }
}

const onRequestDisableSync = async () => {
  const full = (await bookshelf.loadFullResource(shelfPorts(), props.resource)) ?? props.resource
  if (hasOfficialCloudFile(full)) {
    isMarkOpen.value = false
    emit('confirmNoSync')
    return
  }
  await onSetAllowSync(false)
}

watch(
  () => props.resource.id,
  () => {
    isMarkOpen.value = false
    isEnrichMenuOpen.value = false
  },
)

const defaultCoverSrc = computed(() => {
  const name = props.resource.fileName || props.resource.title || ''
  const extension = (props.resource.extension || getExtension(name, true) || '').toLowerCase()
  return joinHostAssetUrl(formatCatalogCover(extension))
})
const emptyHint = computed(() => t('bookshelf.detailEmpty', 'None'))
const editIconClass =
  '-m-1 size-8 invisible text-muted-foreground group-hover:visible group-focus-within:visible [@media(hover:none)]:visible'
</script>

<template>
  <div
    class="relative flex h-full min-h-0 flex-col overflow-hidden"
    data-id="resource-detail"
  >
    <div
      :class="[isCoarsePointer ? '' : THIN_SCROLLBAR_CLASS, 'pb-20']"
      class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-none"
    >
      <div class="flex flex-col gap-3 px-4 pt-2 pb-2">
        <div class="flex items-start gap-4">
          <div class="relative h-[133px] w-[100px] shrink-0 overflow-hidden rounded-lg">
            <img
              :src="coverSrc || defaultCoverSrc"
              alt=""
              draggable="false"
              class="h-full w-full object-cover [-webkit-user-drag:none]"
            >
            <span
              v-if="bookshelf.showSyncBadge"
              class="absolute start-1 top-1 max-w-[calc(100%-0.5rem)] truncate rounded-[3px] px-1 py-px text-[10px] leading-4 text-white"
              :class="isUnsynced ? 'bg-black/65' : 'bg-emerald-700/80'"
              :data-id="isUnsynced ? 'resource-detail-cover-unsynced' : 'resource-detail-cover-synced'"
            >
              {{ syncBadgeText }}
            </span>
            <button
              type="button"
              class="absolute bottom-1 end-1 flex size-8 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm disabled:opacity-50"
              data-id="resource-detail-change-cover"
              :title="t('bookshelf.changeCover', 'Change cover')"
              :disabled="isCoverBusy"
              @click="onPickCover"
            >
              <Image class="size-3.5" />
            </button>
            <input
              ref="coverInputRef"
              class="hidden"
              type="file"
              accept=".png,.jpg,.jpeg,.bmp"
              data-id="resource-detail-cover-input"
              @change="onCoverFile"
            >
          </div>
          <div class="flex min-w-0 flex-1 flex-col gap-2">
            <div class="group flex items-center gap-1 text-start text-[16px] leading-snug font-semibold ">
              <span class="min-w-0 break-words">{{ displayTitle }}</span>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                :class="['-mx-1 -mt-0.5 -mb-1 size-8 shrink-0 invisible text-muted-foreground group-hover:visible group-focus-within:visible [@media(hover:none)]:visible']"
                data-id="resource-detail-edit-title"
                :title="t('bookshelf.editBook', 'Edit')"
                @click="emit('edit')"
              >
                <Pencil class="size-3" />
              </Button>
            </div>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
              <span v-if="authorText">{{ authorText }}</span>
              <span v-if="publisherText">{{ publisherText }}</span>
              <span v-if="sizeText">{{ sizeText }}</span>
              <span v-if="sourceText">{{ sourceText }}</span>
              <span v-if="extensionText">{{ extensionText }}</span>
            </div>
            <div class="flex items-center gap-3 text-[13px] text-muted-foreground">
              <span class="inline-flex items-center gap-1">
                <Clock class="size-3" />
                {{ durationText }}
              </span>
              <span class="inline-flex items-center gap-1">
                <Gauge class="size-3" />
                {{ progressText }}
              </span>
            </div>
          </div>
        </div>

        <!-- <div class="flex items-center gap-2">
          <PopoverRoot v-model:open="isMarkOpen">
            <PopoverTrigger as-child>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-id="resource-detail-mark-as"
                :class="isCoarsePointer ? 'min-h-11' : ''"
              >
                <FlagTriangleLeft />
                {{ t('bookshelf.markAs', 'Mark as…') }}
              </Button>
            </PopoverTrigger>
            <PopoverPortal>
              <PopoverContent
                side="bottom"
                align="start"
                :side-offset="8"
                class="z-50 min-w-52 rounded-md border bg-popover p-2 text-popover-foreground shadow-md"
                data-id="resource-detail-mark-menu"
              >
                <MarkAsMenuContent
                  :resources="markResources"
                  @mark-read-status="onMarkReadStatus"
                  @set-allow-sync="onSetAllowSync"
                  @request-disable-sync="onRequestDisableSync"
                />
              </PopoverContent>
            </PopoverPortal>
          </PopoverRoot>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            class="ms-auto text-destructive hover:bg-destructive/10 hover:text-destructive"
            :class="isCoarsePointer ? 'min-h-11' : ''"
            data-id="resource-detail-delete"
            @click="emit('delete')"
          >
            <Trash2 />
            {{ t('bookshelf.delete', 'Delete') }}
          </Button>
        </div> -->

        <div class="flex flex-col gap-2.5 text-[13px]">
          <div
            v-if="showFileNameRow"
            class="flex flex-wrap gap-x-2 gap-y-1"
          >
            <span class="font-semibold">{{ t('bookshelf.fileName', 'File name') }}</span>
            <span class="min-w-0 break-words text-muted-foreground">{{ fileName }}</span>
          </div>
          <div class="flex flex-wrap gap-x-2 gap-y-1">
            <span class="font-semibold">{{ t('bookshelf.recentReading', 'Last read') }}</span>
            <span
              class="text-muted-foreground"
              :title="lastRead.title || undefined"
            >{{ lastRead.label || '—' }}</span>
          </div>
          <div
            v-if="issueDateText"
            class="flex flex-wrap gap-x-2 gap-y-1"
          >
            <span class="font-semibold">{{ t('bookshelf.issueDate', 'Published') }}</span>
            <span class="text-muted-foreground">{{ issueDateText }}</span>
          </div>
          <div class="group flex flex-wrap items-start gap-x-2 gap-y-1">
            <span class="font-semibold">{{ t('bookshelf.classification', 'Folder') }}</span>
            <div class="flex items-center min-w-0 flex-1 flex-wrap gap-2">
              <span
                v-if="folderTitle"
                class="rounded-full bg-muted px-2 py-0.5 text-xs"
              >{{ folderTitle }}</span>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                :class="editIconClass"
                data-id="resource-detail-move"
                :title="t('bookshelf.moveTo', 'Move to…')"
                @click="emit('move')"
              >
                <Pencil class="size-3" />
              </Button>
            </div>
          </div>
          <div
            v-if="mergedTags.length"
            class="flex flex-wrap items-start gap-x-2 gap-y-1"
          >
            <span class="font-semibold">{{ t('bookshelf.tags', 'Tags') }}</span>
            <div class="flex min-w-0 flex-1 flex-wrap gap-1.5">
              <span
                v-for="tag in mergedTags"
                :key="tag"
                class="rounded-full bg-muted px-2 py-0.5 text-xs"
              >{{ tag }}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="mx-4 my-2.5 border-t" />

      <div class="flex flex-col gap-5 px-4 pt-2 pb-5">
        <div
          v-if="hasResumeHook"
          class="rounded-lg bg-muted/60 px-3 py-2.5 text-sm leading-6 break-words text-foreground"
          data-id="resource-detail-resume-hook"
        >
          <p
            v-if="resumeRecap"
            data-id="resource-detail-resume-recap"
          >
            <span class="text-muted-foreground">{{ t('bookshelf.resumeHookRecap', 'Last time') }} · </span>
            {{ resumeRecap }}
          </p>
          <p
            v-if="resumeNext"
            class="mt-1"
            data-id="resource-detail-resume-next"
          >
            <span class="text-muted-foreground">{{ t('bookshelf.resumeHookNext', 'Up next') }} · </span>
            {{ resumeNext }}
          </p>
        </div>
        <div class="flex flex-col gap-2">
          <div class="flex min-w-0 items-center justify-end">
            <div class="inline-flex">
              <Button
                type="button"
                size="sm"
                variant="outline"
                class="rounded-e-none"
                data-id="resource-detail-enrich"
                :title="enrichStatusTitle"
                @click="onEnrichStatusClick"
              >
                <LoaderCircle
                  v-if="enrichStatusKind === 'running'"
                  class="animate-spin"
                />
                <RefreshCw
                  v-else-if="enrichStatusKind === 'failed'"
                  :class="hasSucceededEnrich ? undefined : 'text-destructive'"
                />
                <Sparkles v-else :stroke-width="1.75" />
                {{ t('bookshelf.enrichDetails', 'Generate synopsis') }}
              </Button>
              <PopoverRoot v-model:open="isEnrichMenuOpen">
                <PopoverTrigger as-child>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    class="-ms-px rounded-s-none px-1.5"
                    data-id="resource-detail-enrich-menu"
                    :title="t('bookshelf.settings', 'Settings')"
                    :aria-label="t('bookshelf.settings', 'Settings')"
                    :aria-expanded="isEnrichMenuOpen"
                    @click.stop
                  >
                    <ChevronDown
                      class="size-3.5 transition-transform"
                      :class="isEnrichMenuOpen ? 'rotate-180' : ''"
                    />
                  </Button>
                </PopoverTrigger>
                <PopoverPortal>
                  <PopoverContent
                    side="bottom"
                    align="end"
                    :side-offset="4"
                    class="z-50 min-w-28 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
                    data-id="resource-detail-enrich-menu-panel"
                  >
                    <button
                      type="button"
                      class="flex w-full items-center whitespace-nowrap rounded-sm px-2.5 py-1.5 text-start text-sm hover:bg-accent"
                      data-id="resource-detail-enrich-settings"
                      @click="onOpenEnrichSettings"
                    >
                      {{ t('bookshelf.settings', 'Settings') }}
                    </button>
                  </PopoverContent>
                </PopoverPortal>
              </PopoverRoot>
            </div>
          </div>

          <section class="group flex min-w-0 flex-col gap-2">
          <h3 class="m-0 flex items-center gap-1 text-start text-sm font-semibold">
            {{ t('bookshelf.detailAbstract', 'Synopsis') }}
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              :class="editIconClass"
              data-id="resource-detail-edit-abstract"
              :title="t('bookshelf.editBook', 'Edit')"
              @click="emit('editDetail', 'abstract')"
            >
              <Pencil class="size-3" />
            </Button>
          </h3>
          <div
            v-if="!abstractText && !additionalInfo"
            class="py-4 text-center text-sm text-muted-foreground"
          >
            {{ emptyHint }}
          </div>
          <div
            v-else
            class="whitespace-pre-wrap break-words text-start text-sm leading-6 text-muted-foreground"
          >
            <p
              v-if="abstractText"
              class="mb-2.5"
            >
              {{ abstractText }}
            </p>
            <p v-if="additionalInfo">
              {{ additionalInfo }}
            </p>
          </div>
        </section>
        </div>

        <section class="group flex min-w-0 flex-col gap-2">
          <h3 class="m-0 flex items-center gap-1 text-start text-sm font-semibold">
            {{ t('bookshelf.detailAuthorInfo', 'About the author') }}
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              :class="editIconClass"
              data-id="resource-detail-edit-author-info"
              :title="t('bookshelf.editBook', 'Edit')"
              @click="emit('editDetail', 'authorInfo')"
            >
              <Pencil class="size-3" />
            </Button>
          </h3>
          <p
            v-if="authorInfoText"
            class="m-0 whitespace-pre-wrap break-words text-start text-sm leading-6 text-muted-foreground"
          >
            {{ authorInfoText }}
          </p>
          <div
            v-else
            class="py-4 text-center text-sm text-muted-foreground"
          >
            {{ emptyHint }}
          </div>
        </section>

        <section class="group flex min-w-0 flex-col gap-2">
          <h3 class="m-0 flex items-center gap-1 text-start text-sm font-semibold">
            {{ t('bookshelf.detailBackground', 'Historical background') }}
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              :class="editIconClass"
              data-id="resource-detail-edit-background"
              :title="t('bookshelf.editBook', 'Edit')"
              @click="emit('editDetail', 'backgroundInfo')"
            >
              <Pencil class="size-3" />
            </Button>
          </h3>
          <p
            v-if="backgroundInfoText"
            class="m-0 whitespace-pre-wrap break-words text-start text-sm leading-6 text-muted-foreground"
          >
            {{ backgroundInfoText }}
          </p>
          <div
            v-else
            class="py-4 text-center text-sm text-muted-foreground"
          >
            {{ emptyHint }}
          </div>
        </section>

        <section class="flex min-w-0 flex-col gap-2">
          <h3 class="m-0 text-start text-sm font-semibold">
            {{ t('bookshelf.detailRelated', 'Related books') }}
          </h3>
          <div
            v-if="recommendedBooks.length === 0"
            class="py-4 text-center text-sm text-muted-foreground"
          >
            {{ emptyHint }}
          </div>
          <div
            v-else
            class="flex flex-col gap-3"
          >
            <div
              v-for="(book, idx) in recommendedBooks"
              :key="idx + '-' + (book.title || '') + '-' + (book.author || '')"
              class="rounded-lg bg-muted/60 px-3 py-2.5"
            >
              <div
                v-if="book.title?.trim()"
                class="mb-1 text-start text-sm font-semibold"
              >
                {{ book.title.trim() }}
              </div>
              <div
                v-if="book.author?.trim()"
                class="mb-1.5 text-start text-[13px] text-muted-foreground"
              >
                {{ book.author.trim() }}
              </div>
              <p
                v-if="book.introduction?.trim()"
                class="m-0 whitespace-pre-wrap break-words text-start text-[13px] leading-5 text-muted-foreground"
              >
                {{ book.introduction.trim() }}
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
    <div
      class="pointer-events-none absolute inset-x-0 bottom-[calc(var(--safe-gutter)+var(--safe-b))] z-10 flex flex-col items-center gap-2 px-4"
      data-id="resource-detail-start-reading-wrap"
    >
      <button
        class="pointer-events-auto flex items-center gap-2 rounded-full border border-border bg-popover/95 px-4 py-2.5 text-sm font-medium text-foreground shadow-[0_8px_24px_rgba(0,0,0,0.14)] backdrop-blur-sm hover:bg-accent"
        :class="isCoarsePointer ? 'min-h-11' : ''"
        type="button"
        data-id="resource-detail-start-reading"
        @click="startReading"
      >
        <BookOpen class="size-4 shrink-0" />
        <span class="min-w-0 truncate">{{ readingCtaText }}</span>
      </button>
    </div>
  </div>
</template>
