<script setup lang="ts">
import type { Reader } from '@foxycape/core/kernal'
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronDown, ChevronLeft, ChevronsUpDown, CircleHelp, LoaderCircle, RefreshCw, Settings, Share2 } from '@lucide/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import type { DocumentCitation } from '@/ai/chat'
import { loadAiReplyLanguage, resolveInuseModelLabel } from '@/ai/chat/aiPrefs'
import { useModelProvider } from '@/ai/llm'
import type { AiTranslatorContextDeps } from '@/services/translator'
import { CustomError } from '@/lib/error'
import { onInuseModelChange } from '@/ai/llm/model/inuseModelChange'
import StackedChoiceButton from '@/components/reader-chrome/settings/StackedChoiceButton.vue'
import { Button } from '@/components/ui/button'
import { useDismissOnOutside } from '@/composables'
import { useLocale } from '@/i18n'
import { useWorkspaceStore } from '@/stores'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import {
  buildDeeperExplainPrompt,
  explainPassage,
  type ExplainPassageBookContext,
  type ExplainPassageDetail,
} from './explainPassage'
import { findCachedExplanation, upsertExplainPassage } from './explainStore'
import { loadExplainPassagePrefs, saveExplainPassagePrefs } from './prefs'

const props = defineProps<{
  translatorDeps: AiTranslatorContextDeps
  sourceText: string
  markId?: string
  simpleId?: string
  citation?: DocumentCitation | null
  reader?: Reader
  bookTitle?: string
  author?: string
  chapterTitle?: string
  abstract?: string
  backgroundInfo?: string
  nearbyText?: string
  active: boolean
}>()

const emit = defineEmits<{
  back: []
  deeper: [prompt: string]
  layout: []
  quotaExhausted: []
  openModelSettings: []
  openLanguageSettings: []
  share: [text: string]
}>()

const { t, language } = useLocale()
const workspace = useWorkspaceStore()
const text = ref('')
const errorMessage = ref('')
const isLoading = ref(true)
const detail = ref<ExplainPassageDetail>('brief')
const preferredDetail = ref<ExplainPassageDetail>('brief')
const settingsOpen = ref(false)
const detailOpen = ref(false)
const furtherOpen = ref(false)
const furtherTriggerEl = ref<HTMLElement | null>(null)
const furtherMenuEl = ref<HTMLElement | null>(null)
const detailTriggerEl = ref<HTMLElement | null>(null)
const detailMenuEl = ref<HTMLElement | null>(null)
let abort: AbortController | null = null
let requestSeq = 0
let inputSyncSeq = 0
let appliedModelKey = ''
let appliedLanguageCode = ''
let inputsReady = false
let removeInuseModelListener: (() => void) | undefined

const bookContext = (): ExplainPassageBookContext => ({
  bookTitle: props.bookTitle,
  author: props.author,
  chapterTitle: props.chapterTitle,
  abstract: props.abstract,
  backgroundInfo: props.backgroundInfo,
  nearbyText: props.nearbyText,
})

const detailOptions = [
  { value: 'brief' as const, label: () => t('reader.explainPassageBrief', 'Brief') },
  { value: 'detailed' as const, label: () => t('reader.explainPassageDetailed', 'Detailed') },
]

const detailLabel = () =>
  detailOptions.find((option) => option.value === preferredDetail.value)?.label() ?? preferredDetail.value

const inuseModelLabel = ref('')
const replyLanguageTitle = ref('')

const modelDeps = () => {
  const deps = props.translatorDeps
  return {
    deps: { kv: deps.storage.kv, account: deps.account, locale: deps.locale },
    events: deps.events,
  }
}

const llmDeps = () => {
  const deps = props.translatorDeps
  return {
    deps: {
      apiClient: deps.apiClient,
      account: deps.account,
      aiQuota: deps.aiQuota,
      kv: deps.storage.kv,
      locale: deps.locale,
    },
    events: deps.events,
  }
}

const refreshModelLabel = async () => {
  try {
    const { deps, events } = modelDeps()
    inuseModelLabel.value = await resolveInuseModelLabel(deps, events)
  } catch {
    inuseModelLabel.value = ''
  }
}

const resolveReplyLanguage = async () => {
  try {
    const deps = props.translatorDeps
    const replyLanguage = await loadAiReplyLanguage({
      httpClient: deps.httpClient,
      storage: deps.storage,
      locale: deps.locale,
    })
    replyLanguageTitle.value = replyLanguage.title || replyLanguage.code
    return replyLanguage.code || language.value
  } catch {
    replyLanguageTitle.value = ''
    return language.value
  }
}

const readModelKey = async () => {
  try {
    const { deps, events } = modelDeps()
    const inuse = await useModelProvider(deps, events).getInuseModel()
    return `${inuse.platformId}\0${inuse.model}`
  } catch {
    return appliedModelKey
  }
}

const requestLayout = async () => {
  await nextTick()
  emit('layout')
}

const closeMenus = () => {
  const wasOpen = settingsOpen.value || detailOpen.value
  settingsOpen.value = false
  detailOpen.value = false
  if (wasOpen) {
    void requestLayout()
  }
}

const onHeaderBack = () => {
  if (furtherOpen.value) {
    furtherOpen.value = false
    return
  }
  if (settingsOpen.value) {
    closeMenus()
    return
  }
  emit('back')
}

const onPickFurtherDeeper = () => {
  furtherOpen.value = false
  void onDeeper()
}

useDismissOnOutside({
  isOpen: furtherOpen,
  getRoots: () => [furtherTriggerEl.value, furtherMenuEl.value],
  onDismiss: () => {
    furtherOpen.value = false
  },
})

useDismissOnOutside({
  isOpen: detailOpen,
  getRoots: () => [detailTriggerEl.value, detailMenuEl.value],
  onDismiss: () => {
    detailOpen.value = false
  },
})

const explainFailureText = (reason?: string) => {
  const headline = t('reader.explainPassageFailed', 'Could not explain this passage.')
  const detail =
    reason?.split('\n').map((line) => line.trim()).find(Boolean)
    || t('reader.explainPassageNoContent', 'The model returned no content.')
  return `${headline}\n${detail}`
}

const readErrorReason = (error: unknown) => {
  if (error instanceof Error && error.message.trim()) {
    return error.message
  }
  return ''
}

const runExplain = async (options?: { bypassCache?: boolean }) => {
  abort?.abort()
  abort = new AbortController()
  const seq = ++requestSeq
  const simpleId = props.simpleId?.trim() ?? ''
  const markId = props.markId?.trim() ?? ''
  if (markId && !options?.bypassCache) {
    const cached = await findCachedExplanation(markId, detail.value)
    if (seq !== requestSeq || abort.signal.aborted) {
      return
    }
    if (cached) {
      text.value = cached
      errorMessage.value = ''
      isLoading.value = false
      await requestLayout()
      return
    }
  }
  isLoading.value = true
  await requestLayout()
  try {
    const responseLanguage = await resolveReplyLanguage()
    if (seq !== requestSeq || abort.signal.aborted) {
      return
    }
    const { deps, events } = llmDeps()
    const result = await explainPassage(deps, events, {
      passage: props.sourceText,
      responseLanguage,
      uiLanguage: language.value,
      detail: detail.value,
      signal: abort.signal,
      ...bookContext(),
    })
    if (seq !== requestSeq || abort.signal.aborted) {
      return
    }
    if (!result) {
      text.value = ''
      errorMessage.value = explainFailureText()
    } else {
      text.value = result
      errorMessage.value = ''
    }
    if (result && simpleId && markId) {
      await upsertExplainPassage({
        markId,
        simpleId,
        text: props.sourceText,
        detail: detail.value,
        explanation: result,
        citation: props.citation,
        chapterTitle: props.chapterTitle,
        reader: props.reader,
      })
    }
  } catch (error) {
    if (seq !== requestSeq || abort.signal.aborted) {
      return
    }
    if (error instanceof CustomError && error.code === 'no-ai-token') {
      emit('quotaExhausted')
      return
    }
    text.value = ''
    errorMessage.value = explainFailureText(readErrorReason(error))
  } finally {
    if (seq === requestSeq && !abort.signal.aborted) {
      isLoading.value = false
      await requestLayout()
    }
  }
}

const toggleSettings = () => {
  settingsOpen.value = !settingsOpen.value
  if (!settingsOpen.value) {
    detailOpen.value = false
  } else {
    void refreshModelLabel()
    void resolveReplyLanguage()
  }
  void requestLayout()
}

const closeSettings = () => {
  settingsOpen.value = false
  detailOpen.value = false
}

const openModelSettings = () => {
  closeSettings()
  emit('openModelSettings')
}

const openLanguageSettings = () => {
  closeSettings()
  emit('openLanguageSettings')
}

const toggleDetailMenu = () => {
  detailOpen.value = !detailOpen.value
  void requestLayout()
}

const onPickDetail = async (next: ExplainPassageDetail) => {
  furtherOpen.value = false
  detailOpen.value = false
  preferredDetail.value = next
  await saveExplainPassagePrefs({ detail: next })
  if (detail.value === next) {
    void requestLayout()
    return
  }
  detail.value = next
  await runExplain()
}

const onFurther = async () => {
  furtherOpen.value = false
  if (detail.value === 'detailed') {
    return
  }
  detail.value = 'detailed'
  await runExplain()
}

const onInputsChanged = async () => {
  if (!props.active || !inputsReady) {
    return
  }
  const seq = ++inputSyncSeq
  const [model, languageCode] = await Promise.all([readModelKey(), resolveReplyLanguage()])
  if (seq !== inputSyncSeq || !props.active) {
    return
  }
  await refreshModelLabel()
  if (seq !== inputSyncSeq || !props.active) {
    return
  }
  if (model === appliedModelKey && languageCode === appliedLanguageCode) {
    return
  }
  appliedModelKey = model
  appliedLanguageCode = languageCode
  await runExplain({ bypassCache: true })
}

watch(
  () => workspace.showAiLanguageSettings,
  (isOpen, wasOpen) => {
    if (wasOpen && !isOpen) {
      void onInputsChanged()
    }
  },
)

watch(
  () => props.active,
  (active) => {
    if (active) {
      void onInputsChanged()
    }
  },
)

const visibleCardText = () => {
  if (isLoading.value || errorMessage.value) {
    return ''
  }
  return text.value.trim()
}

const onRetry = () => {
  void runExplain({ bypassCache: true })
}

const onDeeper = async () => {
  const markId = props.markId?.trim() ?? ''
  const [cachedBrief, cachedDetailed] = markId
    ? await Promise.all([
        findCachedExplanation(markId, 'brief'),
        findCachedExplanation(markId, 'detailed'),
      ])
    : [undefined, undefined]
  const visible = visibleCardText()
  emit(
    'deeper',
    buildDeeperExplainPrompt({
      passage: props.sourceText,
      language: await resolveReplyLanguage(),
      uiLanguage: language.value,
      briefExplanation: detail.value === 'brief' ? visible || cachedBrief : cachedBrief,
      detailedExplanation: detail.value === 'detailed' ? visible || cachedDetailed : cachedDetailed,
      ...bookContext(),
    }),
  )
}

onMounted(async () => {
  await requestLayout()
  const prefs = await loadExplainPassagePrefs()
  detail.value = prefs.detail
  preferredDetail.value = prefs.detail
  const [model, languageCode] = await Promise.all([
    readModelKey(),
    resolveReplyLanguage(),
    refreshModelLabel(),
  ])
  appliedModelKey = model
  appliedLanguageCode = languageCode
  inputsReady = true
  removeInuseModelListener = onInuseModelChange(() => {
    void onInputsChanged()
  })
  await runExplain()
})

onBeforeUnmount(() => {
  removeInuseModelListener?.()
  removeInuseModelListener = undefined
  abort?.abort()
})
</script>

<template>
  <div
    data-explain-passage-panel
    class="flex max-h-[min(70vh,480px,var(--mark-panel-max-h,70vh))] w-full max-w-full min-w-0 flex-col rounded-xl border border-border bg-popover text-popover-foreground shadow-md"
    :class="detailOpen ? 'overflow-visible' : 'overflow-hidden'"
    :aria-busy="isLoading"
    @pointerdown.stop
  >
    <div class="relative z-20 grid min-h-10 grid-cols-[1fr_auto_1fr] items-center gap-1 px-2 py-1">
      <div class="flex items-center">
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          class="size-8 text-muted-foreground"
          :aria-label="settingsOpen ? t('reader.back', 'Back') : t('reader.backToToolbar', 'Back')"
          :title="settingsOpen ? t('reader.back', 'Back') : t('reader.backToToolbar', 'Back')"
          @click.stop="onHeaderBack"
        >
          <ChevronLeft class="size-4 rtl:-scale-x-100" />
        </Button>
      </div>
      <span class="text-center text-[13px] font-normal leading-[1.4] text-foreground/70">
        {{ settingsOpen ? t('reader.explainPassageSettings', 'Explanation settings') : t('reader.explainPassage', 'Explain this passage') }}
      </span>
      <div class="flex items-center justify-end">
        <Button
          v-show="!settingsOpen"
          type="button"
          size="icon-sm"
          variant="ghost"
          class="size-8 text-muted-foreground"
          :aria-label="t('reader.explainPassageSettings', 'Explanation settings')"
          :title="t('reader.explainPassageSettings', 'Explanation settings')"
          :aria-expanded="settingsOpen"
          @click.stop="toggleSettings"
        >
          <Settings class="size-3.5" />
        </Button>
      </div>
    </div>

    <div
      v-if="settingsOpen"
      class="flex flex-col px-1.5 pb-2"
    >
      <div class="flex items-center justify-between gap-3 px-3 py-2">
        <span class="flex min-w-0 items-center gap-0.5">
          <span class="min-w-0 text-sm">
            {{ t('reader.explainPassageDetail', 'Default detail') }}
          </span>
          <PopoverRoot>
            <PopoverTrigger as-child>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                class="group/hit -m-1 size-8 shrink-0 bg-transparent p-0 text-muted-foreground hover:bg-transparent"
                :aria-label="t('reader.explainPassageDetail', 'Default detail')"
              >
                <span class="inline-flex size-6 items-center justify-center rounded-md group-hover/hit:bg-accent">
                  <CircleHelp class="size-3.5" :stroke-width="1.5" />
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverPortal>
              <PopoverContent
                side="bottom"
                align="start"
                :side-offset="4"
                class="z-[90] w-56 rounded-md border bg-popover px-3 py-2 text-xs leading-5 text-popover-foreground shadow-md"
                @pointerdown.stop
              >
                <p class="m-0">
                  <span class="text-foreground">{{ t('reader.explainPassageBrief', 'Brief') }}</span>{{ t('reader.explainPassageDetailBriefHint', ': Keeps you reading.') }}
                </p>
                <p class="m-0 mt-1">
                  <span class="text-foreground">{{ t('reader.explainPassageDetailed', 'Detailed') }}</span>{{ t('reader.explainPassageDetailDetailedHint', ': Makes this passage clear.') }}
                </p>
              </PopoverContent>
            </PopoverPortal>
          </PopoverRoot>
        </span>
        <div class="relative shrink-0">
          <button
            ref="detailTriggerEl"
            type="button"
            class="inline-flex h-7 min-w-0 items-center justify-center gap-0.5 rounded-md bg-brand-primary px-2 text-xs text-white hover:bg-brand-primary/90"
            :aria-expanded="detailOpen"
            @click.stop="toggleDetailMenu"
          >
            <span class="min-w-0 whitespace-nowrap">{{ detailLabel() }}</span>
            <ChevronsUpDown class="size-3 shrink-0 text-white" />
          </button>
          <Transition name="pop-scale">
            <div
              v-if="detailOpen"
              ref="detailMenuEl"
              class="pop-scale pop-origin-top-end absolute end-0 top-full z-30 mt-0.5 flex w-max min-w-24 flex-col gap-1 overflow-hidden rounded-md border border-border bg-popover py-2 px-3 shadow-md"
              @pointerdown.stop
            >
              <button
                v-for="option in detailOptions"
                :key="option.value"
                type="button"
                class="flex w-full whitespace-nowrap rounded-md px-2 py-1.5 text-start text-xs hover:bg-accent"
                :class="preferredDetail === option.value ? 'bg-accent' : ''"
                :aria-selected="preferredDetail === option.value"
                @click.stop="onPickDetail(option.value)"
              >
                {{ option.label() }}
              </button>
            </div>
          </Transition>
        </div>
      </div>
      <div class="my-1 h-px bg-border" />
      <StackedChoiceButton
        class="px-3"
        :label="t('reader.modelConfig', 'Model configuration')"
        :value="inuseModelLabel || t('reader.modelConfig', 'Model configuration')"
        @click.stop="openModelSettings"
      />
      <StackedChoiceButton
        class="px-3"
        :label="t('reader.replyLanguage', 'Reply language')"
        :value="replyLanguageTitle || t('reader.replyLanguage', 'Reply language')"
        @click.stop="openLanguageSettings"
      />
    </div>

    <div
      v-else
      class="flex flex-col gap-1.5 px-3 pb-2 overflow-hidden"
    >
      <p
        v-if="isLoading"
        class="m-0 flex items-center gap-2 text-sm leading-6 text-muted-foreground"
      >
        <LoaderCircle class="size-4 shrink-0 animate-spin" />
        {{ t('reader.explainPassageLoading', 'Explaining this passage…') }}
      </p>
      <p
        v-else-if="errorMessage"
        class="m-0 max-h-[250px] overflow-auto whitespace-pre-wrap break-words rounded-md bg-destructive/10 px-2 py-1.5 text-sm leading-6 text-black dark:text-popover-foreground [overflow-wrap:anywhere]"
        :class="[THIN_SCROLLBAR_CLASS]"
      >
        {{ errorMessage }}
      </p>
      <p
        v-else
        class="m-0 whitespace-pre-wrap break-words text-sm max-h-[250px] leading-6 text-foreground [overflow-wrap:anywhere] overflow-auto select-text"
       :class="[THIN_SCROLLBAR_CLASS]"
        >
        {{ text }}
      </p>
      <div class="flex items-center gap-2" :class="errorMessage ? 'justify-start' : 'justify-end'">
        <Button
          v-if="errorMessage"
          type="button"
          size="xs"
          class="px-3 leading-none"
          :disabled="isLoading"
          @click.stop="onRetry"
        >
          <RefreshCw class="size-3" />
          {{ t('reader.retry', 'Retry') }}
        </Button>
        <template v-else>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          class="size-8 text-muted-foreground"
          :disabled="isLoading || !text.trim()"
          :aria-label="t('reader.share', 'Share')"
          :title="t('reader.share', 'Share')"
          @click.stop="emit('share', text)"
        >
          <Share2 class="size-3.5" />
        </Button>
        <div
          v-if="detail === 'brief'"
          class="inline-flex overflow-hidden rounded-md"
        >
          <Button
            type="button"
            size="xs"
            class="rounded-none px-3 leading-none"
            :disabled="isLoading"
            @click.stop="onFurther"
          >
            {{ t('reader.explainPassageFurther', 'A bit more') }}
          </Button>
          <span ref="furtherTriggerEl" class="inline-flex">
            <PopoverRoot v-model:open="furtherOpen">
              <PopoverTrigger as-child>
                <Button
                  type="button"
                  size="xs"
                  class="rounded-none border-s border-primary-foreground/30 px-1.5"
                  :disabled="isLoading"
                  :aria-expanded="furtherOpen"
                  :aria-label="t('reader.explainPassageDeeper', 'Learn more')"
                  @click.stop
                >
                  <ChevronDown class="size-3.5" />
                </Button>
              </PopoverTrigger>
              <PopoverPortal>
                <PopoverContent
                  side="bottom"
                  align="end"
                  :side-offset="4"
                  class="z-[90] w-max rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md"
                  @pointerdown.stop
                >
                  <div ref="furtherMenuEl">
                    <button
                      type="button"
                      class="flex w-full whitespace-nowrap rounded-md px-2 py-1.5 text-start text-xs hover:bg-accent"
                      @click.stop="onPickFurtherDeeper"
                    >
                      {{ t('reader.explainPassageDeeper', 'Learn more') }}
                    </button>
                  </div>
                </PopoverContent>
              </PopoverPortal>
            </PopoverRoot>
          </span>
        </div>
        <Button
          v-else
          type="button"
          size="xs"
          class="px-3 leading-none"
          :disabled="isLoading"
          @click.stop="onDeeper"
        >
          {{ t('reader.explainPassageDeeper', 'Learn more') }}
        </Button>
        </template>
      </div>
    </div>
  </div>
</template>
