<script setup lang="ts">
import type { Reader } from '@foxycape/core/kernal'
import type { IOwner } from '@/identity/IOwner'
import type { ITtsService } from '@/services/tts/ITtsService'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronLeft, ChevronsUpDown, LoaderCircle, Pause, RefreshCw, Settings, Share2, Volume2 } from '@lucide/vue'
import type { DocumentCitation } from '@/ai/chat'
import { loadAiReplyLanguage, resolveInuseModelLabel } from '@/ai/chat/aiPrefs'
import type { AiTranslatorContextDeps } from '@/services/translator'
import type { ILlmClient } from '@/ai/llm/ILlmClient'
import type { ILlmModelProvider } from '@/ai/llm/model/ILlmModelProvider'
import { CustomError } from '@/lib/error'
import { onInuseModelChange } from '@/ai/llm/model/inuseModelChange'
import StackedChoiceButton from '@/components/reader-settings/StackedChoiceButton.vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import { useWorkspaceStore } from '@/stores'
import TtsVoices from '@/components/tts/TtsVoices.vue'
import type { TtsVoice } from '@/services/tts/TtsSettings'
import { formatVoiceTitle } from '@/components/tts/voiceDisplay'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import {
  buildDeeperLookupPrompt,
  lookupWord,
  type LookupWordBookContext,
} from '@/fulltext-translate/unstuck/lookupWord'
import { findCachedLookup, upsertLookupWord } from '@/fulltext-translate/unstuck/lookupStore'
import {
  createLookupSpeaker,
  loadLookupSpeakVoice,
  resolveLookupSpeakVoice,
  saveLookupSpeakVoice,
  type LookupVoice,
} from '@/fulltext-translate/unstuck/speakLookup'

const props = defineProps<{
  translatorDeps: AiTranslatorContextDeps
  ttsService: ITtsService
  owner: IOwner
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
const speakPhase = ref<'idle' | 'loading' | 'playing'>('idle')
let speakSeq = 0
let speakVoiceSeq = 0
const speaker = createLookupSpeaker(props.ttsService, {
  onEnded: () => {
    speakPhase.value = 'idle'
  },
})
const settingsOpen = ref(false)
const voiceOpen = ref(false)
const voices = ref<TtsVoice[]>([])
const bookVoice = ref<LookupVoice | undefined>()
const ttsVoice = ref<LookupVoice | undefined>()
let abort: AbortController | null = null
let requestSeq = 0
let inputSyncSeq = 0
let appliedModelKey = ''
let appliedLanguageCode = ''
let inputsReady = false
let removeInuseModelListener: (() => void) | undefined

const lookupStorePorts = () => ({
  storage: props.translatorDeps.storage,
  owner: props.owner,
})

const bookContext = (): LookupWordBookContext => ({
  bookTitle: props.bookTitle,
  author: props.author,
  chapterTitle: props.chapterTitle,
  bookLanguage: props.bookLanguage,
  abstract: props.abstract,
  backgroundInfo: props.backgroundInfo,
  nearbyText: props.nearbyText,
  currentSentence: props.currentSentence,
})

const currentSentenceText = computed(() => props.currentSentence?.trim() ?? '')
const showCurrentSentence = computed(() => {
  const sentence = currentSentenceText.value
  const selection = props.sourceText.trim()
  return !!sentence && sentence !== selection
})

const inuseModelLabel = ref('')
const replyLanguageTitle = ref('')

const llmDeps = () => {
  const deps = props.translatorDeps
  return {
    deps: {
      apiClient: deps.apiClient,
      account: deps.account,
      aiQuota: deps.aiQuota,
      kv: deps.storage.kv,
      locale: deps.locale,
      isLoggedIn: deps.isLoggedIn,
      llm: deps.llm as ILlmClient,
      modelProvider: deps.modelProvider as ILlmModelProvider,
    },
    events: deps.events,
  }
}

const refreshModelLabel = async () => {
  try {
    inuseModelLabel.value = await resolveInuseModelLabel(props.translatorDeps.modelProvider)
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
    const inuse = await props.translatorDeps.modelProvider.getInuseModel()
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
  if (!settingsOpen.value) {
    return
  }
  settingsOpen.value = false
  void requestLayout()
}

const closeVoiceMenu = () => {
  if (!voiceOpen.value) {
    return
  }
  voiceOpen.value = false
  void requestLayout()
}

const onHeaderBack = () => {
  if (settingsOpen.value) {
    closeMenus()
    return
  }
  if (voiceOpen.value) {
    closeVoiceMenu()
    return
  }
  emit('back')
}

const lookupFailureText = (reason?: string) => {
  const headline = t('reader.lookupWordFailed', 'Could not look this up.')
  const detailText =
    reason?.split('\n').map((line) => line.trim()).find(Boolean)
    || t('reader.lookupWordNoContent', 'The model returned no content.')
  return `${headline}\n${detailText}`
}

const readErrorReason = (error: unknown) => {
  if (error instanceof Error && error.message.trim()) {
    return error.message
  }
  return ''
}

const runLookup = async (options?: { bypassCache?: boolean }) => {
  abort?.abort()
  abort = new AbortController()
  const seq = ++requestSeq
  const simpleId = props.simpleId?.trim() ?? ''
  const markId = props.markId?.trim() ?? ''
  if (markId && !options?.bypassCache) {
    const cached = await findCachedLookup(lookupStorePorts(), markId)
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
    const result = await lookupWord(deps, events, {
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
      errorMessage.value = lookupFailureText()
    } else {
      text.value = result
      errorMessage.value = ''
    }
    if (result && simpleId && markId) {
      await upsertLookupWord(lookupStorePorts(), {
        markId,
        simpleId,
        text: props.sourceText,
        lookup: result,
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
    errorMessage.value = lookupFailureText(readErrorReason(error))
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
    voiceOpen.value = false
    void refreshModelLabel()
    void resolveReplyLanguage()
  }
  void requestLayout()
}

const closeSettings = () => {
  settingsOpen.value = false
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
  await runLookup({ bypassCache: true })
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
      void runLookup()
      return
    }
    void onInputsChanged()
  },
)

const speakVoice = computed(() => resolveLookupSpeakVoice({
  bookVoice: bookVoice.value,
  ttsVoice: ttsVoice.value,
}))

const speakVoiceLabel = computed(() => {
  const current = voices.value.find((item) => item.name === speakVoice.value.voiceName)
  return formatVoiceTitle(current?.displayName) || current?.displayName || speakVoice.value.voiceName
})

const refreshSpeakVoice = async () => {
  const seq = ++speakVoiceSeq
  const simpleId = props.simpleId
  const [stored, current] = await Promise.all([
    loadLookupSpeakVoice(props.translatorDeps.storage.kv, simpleId),
    (async (): Promise<{ voices: TtsVoice[]; voice?: LookupVoice }> => {
      try {
        const tts = await props.ttsService.get()
        const listed = await tts.getVoices()
        return {
          voices: listed,
          voice: {
            voiceName: tts.voiceSettings.voiceName,
            lang: tts.voiceSettings.lang,
          },
        }
      } catch {
        return { voices: [] }
      }
    })(),
  ])
  if (seq !== speakVoiceSeq) {
    return
  }
  voices.value = current.voices
  bookVoice.value = stored
  ttsVoice.value = current.voice
}

const speakLabel = () =>
  speakPhase.value === 'playing'
    ? t('reader.lookupWordSpeakStop', 'Stop')
    : t('reader.lookupWordSpeak', 'Pronounce')

const stopSpeak = () => {
  speakSeq += 1
  speaker.stop()
  speakPhase.value = 'idle'
}

const toggleSpeak = async () => {
  if (speakPhase.value !== 'idle') {
    stopSpeak()
    return
  }
  const source = props.sourceText.trim()
  if (!source) {
    return
  }
  const seq = ++speakSeq
  speakPhase.value = 'loading'
  const result = await speaker.play(source, speakVoice.value)
  if (seq !== speakSeq) {
    return
  }
  if (result !== 'playing') {
    speakPhase.value = 'idle'
    if (result === 'failed') {
      props.reader?.notifier?.info(t('reader.lookupWordSpeakFailed', 'Could not pronounce this.'))
    }
    return
  }
  speakPhase.value = 'playing'
}

const toggleVoiceMenu = () => {
  voiceOpen.value = !voiceOpen.value
  if (voiceOpen.value) {
    settingsOpen.value = false
  }
  void requestLayout()
}

const onPickSpeakVoice = async (voice: TtsVoice) => {
  const next = { voiceName: voice.name, lang: voice.lang }
  bookVoice.value = next
  voiceOpen.value = false
  if (speakPhase.value !== 'idle') {
    stopSpeak()
  }
  await saveLookupSpeakVoice(props.translatorDeps.storage.kv, props.simpleId, next)
  void requestLayout()
}

watch(
  () => props.sourceText,
  () => {
    if (speakPhase.value !== 'idle') {
      stopSpeak()
    }
  },
)

watch(
  () => props.simpleId,
  () => {
    void refreshSpeakVoice()
  },
)

const visibleCardText = () => {
  if (isLoading.value || errorMessage.value) {
    return ''
  }
  return text.value.trim()
}

const onRetry = () => {
  void runLookup({ bypassCache: true })
}

const onDeeper = async () => {
  emit(
    'deeper',
    buildDeeperLookupPrompt({
      passage: props.sourceText,
      language: await resolveReplyLanguage(),
      uiLanguage: language.value,
      cardLookup: visibleCardText(),
      ...bookContext(),
    }),
  )
}

onMounted(async () => {
  await requestLayout()
  void refreshSpeakVoice()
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
    await runLookup()
  }
})

onBeforeUnmount(() => {
  speakSeq += 1
  speaker.dispose()
  removeInuseModelListener?.()
  removeInuseModelListener = undefined
  abort?.abort()
})
</script>

<template>
  <div
    data-lookup-word-panel
    class="flex max-h-[min(70vh,480px,var(--mark-panel-max-h,70vh))] w-full max-w-full min-w-0 flex-col rounded-xl border border-border bg-popover text-popover-foreground shadow-md"
    :class="voiceOpen
      ? 'min-h-[min(50vh,20rem)] overflow-hidden'
      : 'overflow-hidden'"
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
          :aria-label="settingsOpen || voiceOpen ? t('reader.back', 'Back') : t('reader.backToToolbar', 'Back')"
          :title="settingsOpen || voiceOpen ? t('reader.back', 'Back') : t('reader.backToToolbar', 'Back')"
          @click.stop="onHeaderBack"
        >
          <ChevronLeft class="size-4 rtl:-scale-x-100" />
        </Button>
      </div>
      <span class="text-center text-[13px] font-normal leading-[1.4] text-foreground/70">
        {{
          settingsOpen
            ? t('reader.lookupWordSettings', 'Lookup settings')
            : voiceOpen
              ? t('reader.lookupWordSpeakVoice', 'Voice')
              : t('reader.lookupWord', 'Look up')
        }}
      </span>
      <div class="flex items-center justify-end">
        <Button
          v-show="!voiceOpen && !settingsOpen"
          type="button"
          size="icon-sm"
          variant="ghost"
          class="size-8 text-muted-foreground"
          :aria-label="t('reader.lookupWordSettings', 'Lookup settings')"
          :title="t('reader.lookupWordSettings', 'Lookup settings')"
          :aria-expanded="settingsOpen"
          @click.stop="toggleSettings"
        >
          <Settings class="size-3.5" />
        </Button>
      </div>
    </div>

    <div
      v-if="voiceOpen"
      class="flex min-h-0 flex-1 flex-col overflow-hidden px-3 pb-2"
    >
      <TtsVoices
        :translator-deps="translatorDeps"
        :voices="voices"
        :current-voice-name="speakVoice.voiceName"
        @select="onPickSpeakVoice"
      />
    </div>
    <div
      v-else-if="settingsOpen"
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
      <div class="flex min-w-0 items-center gap-0.5">
        <p
          class="m-0 min-w-0 truncate text-sm font-medium leading-6 text-foreground"
          :title="sourceText.trim()"
        >
          {{ sourceText.trim() }}
        </p>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          class="size-8 shrink-0"
          :class="speakPhase === 'playing' ? 'text-foreground' : 'text-muted-foreground'"
          :disabled="!sourceText.trim()"
          :aria-pressed="speakPhase === 'playing'"
          :aria-label="speakLabel()"
          :title="speakLabel()"
          @click.stop="toggleSpeak"
        >
          <LoaderCircle
            v-if="speakPhase === 'loading'"
            class="size-3.5 animate-spin"
          />
          <Pause
            v-else-if="speakPhase === 'playing'"
            class="size-3.5"
          />
          <Volume2
            v-else
            class="size-3.5"
          />
        </Button>
        <button
          type="button"
          class="inline-flex h-7 max-w-28 min-w-0 shrink-0 items-center gap-0.5 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-accent"
          :aria-expanded="voiceOpen"
          :aria-label="t('reader.lookupWordSpeakVoice', 'Voice')"
          :title="speakVoiceLabel"
          @click.stop="toggleVoiceMenu"
        >
          <span class="min-w-0 truncate">{{ speakVoiceLabel }}</span>
          <ChevronsUpDown
            class="size-3 shrink-0 opacity-70"
          />
        </button>
      </div>
      <p
        v-if="showCurrentSentence"
        class="m-0 max-h-16 overflow-auto whitespace-pre-wrap break-words text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]"
        :class="[THIN_SCROLLBAR_CLASS]"
        :title="currentSentenceText"
      >
        {{ currentSentenceText }}
      </p>
      <p
        v-if="isLoading"
        class="m-0 flex items-center gap-2 text-sm leading-6 text-muted-foreground"
      >
        <LoaderCircle class="size-4 shrink-0 animate-spin" />
        {{ t('reader.lookupWordLoading', 'Looking this up…') }}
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
        <Button
          type="button"
          size="xs"
          class="px-3 leading-none"
          :disabled="isLoading || !text.trim()"
          @click.stop="onDeeper"
        >
          {{ t('reader.lookupWordDeeper', 'Learn more') }}
        </Button>
        </template>
      </div>
    </div>
  </div>
</template>
