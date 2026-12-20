<script setup lang="ts">
import { getHostContext, hasHostContext } from '@/hostContext'
import type { Reader } from '@foxycape/core/kernal'
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronLeft, LoaderCircle, RefreshCw, Settings, Share2 } from '@lucide/vue'
import type { DocumentCitation } from '@/ai/chat'
import { loadAiReplyLanguage, resolveInuseModelLabel } from '@/ai/chat/aiPrefs'
import { useModelProvider } from '@/ai/llm'
import type { AiTranslatorContextDeps } from '@/services/translator'
import { CustomError } from '@/lib/error'
import { onInuseModelChange } from '@/ai/llm/model/inuseModelChange'
import StackedChoiceButton from '@/components/reader-chrome/settings/StackedChoiceButton.vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import { useWorkspaceStore } from '@/stores'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import {
  buildDeeperExplainPrompt,
  explainPassage,
  type ExplainPassageBookContext,
} from './explainPassage'
import { findCachedExplanation, upsertExplainPassage } from './explainStore'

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
  bookLanguage?: string
  abstract?: string
  backgroundInfo?: string
  nearbyText?: string
  currentSentence?: string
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
const settingsOpen = ref(false)
let abort: AbortController | null = null
let requestSeq = 0
let inputSyncSeq = 0
let appliedModelKey = ''
let appliedLanguageCode = ''
let inputsReady = false
let removeInuseModelListener: (() => void) | undefined

const explainStorePorts = () =>
  hasHostContext()
    ? { storage: props.translatorDeps.storage, owner: getHostContext().owner }
    : undefined

const bookContext = (): ExplainPassageBookContext => ({
  bookTitle: props.bookTitle,
  author: props.author,
  chapterTitle: props.chapterTitle,
  bookLanguage: props.bookLanguage,
  abstract: props.abstract,
  backgroundInfo: props.backgroundInfo,
  nearbyText: props.nearbyText,
  currentSentence: props.currentSentence,
})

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

const closeSettings = () => {
  if (!settingsOpen.value) {
    return
  }
  settingsOpen.value = false
  void requestLayout()
}

const onHeaderBack = () => {
  if (settingsOpen.value) {
    closeSettings()
    return
  }
  emit('back')
}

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
    const cached = await findCachedExplanation(explainStorePorts(), markId)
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
      await upsertExplainPassage(explainStorePorts(), {
        markId,
        simpleId,
        text: props.sourceText,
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
  if (settingsOpen.value) {
    void refreshModelLabel()
    void resolveReplyLanguage()
  }
  void requestLayout()
}

const openModelSettings = () => {
  closeSettings()
  emit('openModelSettings')
}

const openLanguageSettings = () => {
  closeSettings()
  emit('openLanguageSettings')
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
    if (!active) {
      return
    }
    if (inputsReady && isLoading.value && !text.value && !errorMessage.value) {
      void runExplain()
      return
    }
    void onInputsChanged()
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
  emit(
    'deeper',
    buildDeeperExplainPrompt({
      passage: props.sourceText,
      language: await resolveReplyLanguage(),
      uiLanguage: language.value,
      cardExplanation: visibleCardText(),
      ...bookContext(),
    }),
  )
}

onMounted(async () => {
  await requestLayout()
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
  if (props.active) {
    await runExplain()
  }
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
    class="flex max-h-[min(70vh,480px,var(--mark-panel-max-h,70vh))] w-full max-w-full min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-md"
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
      class="flex flex-col gap-1.5 overflow-hidden px-3 pb-2"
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
        class="m-0 max-h-[250px] overflow-auto whitespace-pre-wrap break-words text-sm leading-6 text-foreground [overflow-wrap:anywhere] select-text"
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
          <Button
            type="button"
            size="xs"
            class="px-3 leading-none"
            :disabled="isLoading || !text.trim()"
            @click.stop="onDeeper"
          >
            {{ t('reader.explainPassageDeeper', 'Learn more') }}
          </Button>
        </template>
      </div>
    </div>
  </div>
</template>
