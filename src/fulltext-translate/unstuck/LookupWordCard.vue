<script setup lang="ts">
import type { Reader } from '@foxycape/core/kernal'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronDown, ChevronLeft, ChevronsUpDown, CircleHelp, LoaderCircle, Pause, RefreshCw, Settings, Share2, Volume2 } from '@lucide/vue'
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
import TtsVoices from '@/services/tts/ui/TtsVoices.vue'
import type { TtsVoice } from '@/services/tts/TtsSettings'
import { formatVoiceTitle } from '@/services/tts/ui/voiceDisplay'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import {
  buildDeeperLookupPrompt,
  lookupWord,
  type LookupWordBookContext,
  type LookupWordDetail,
} from './lookupWord'
import { findCachedLookup, upsertLookupWord } from './lookupStore'
import { loadLookupWordPrefs, saveLookupWordPrefs } from './lookupPrefs'
import {
  createLookupSpeaker,
  loadLookupSpeakVoice,
  resolveLookupSpeakVoice,
  saveLookupSpeakVoice,
  type LookupVoice,
} from './speakLookup'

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
const speaker = createLookupSpeaker({
  onEnded: () => {
    speakPhase.value = 'idle'
  },
})
const detail = ref<LookupWordDetail>('brief')
const preferredDetail = ref<LookupWordDetail>('brief')
const settingsOpen = ref(false)
const detailOpen = ref(false)
const furtherOpen = ref(false)
const furtherTriggerEl = ref<HTMLElement | null>(null)
const furtherMenuEl = ref<HTMLElement | null>(null)
const voiceOpen = ref(false)
const voices = ref<TtsVoice[]>([])
const bookVoice = ref<LookupVoice | undefined>()
const ttsVoice = ref<LookupVoice | undefined>()
const detailTriggerEl = ref<HTMLElement | null>(null)
const detailMenuEl = ref<HTMLElement | null>(null)
let abort: AbortController | null = null
let requestSeq = 0
let inputSyncSeq = 0
let appliedModelKey = ''
let appliedLanguageCode = ''
let inputsReady = false
let removeInuseModelListener: (() => void) | undefined

const bookContext = (): LookupWordBookContext => ({
  bookTitle: props.bookTitle,
  author: props.author,
  chapterTitle: props.chapterTitle,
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

const detailOptions = [
  { value: 'brief' as const, label: () => t('reader.lookupWordBrief', 'Brief') },
  { value: 'detailed' as const, label: () => t('reader.lookupWordDetailed', 'Detailed') },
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

const closeVoiceMenu = () => {
  if (!voiceOpen.value) {
    return
  }
  voiceOpen.value = false
  void requestLayout()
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
  if (voiceOpen.value) {
    closeVoiceMenu()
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
    const cached = await findCachedLookup(markId, detail.value)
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
      detail: detail.value,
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
      await upsertLookupWord({
        markId,
        simpleId,
        text: props.sourceText,
        detail: detail.value,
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
  if (!settingsOpen.value) {
    detailOpen.value = false
  } else {
    voiceOpen.value = false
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

const onPickDetail = async (next: LookupWordDetail) => {
  furtherOpen.value = false
  detailOpen.value = false
  preferredDetail.value = next
  await saveLookupWordPrefs({ detail: next })
  if (detail.value === next) {
    void requestLayout()
    return
  }
  detail.value = next
  await runLookup()
}

const onFurther = async () => {
  furtherOpen.value = false
  if (detail.value === 'detailed') {
    return
  }
  detail.value = 'detailed'
  await runLookup()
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
    if (active) {
      void onInputsChanged()
    }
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
    loadLookupSpeakVoice(simpleId),
    (async (): Promise<{ voices: TtsVoice[]; voice?: LookupVoice }> => {
      try {
        const { getTts } = await import('@/services/tts/createTts')
        const tts = await getTts()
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
    detailOpen.value = false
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
  await saveLookupSpeakVoice(props.simpleId, next)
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
  const markId = props.markId?.trim() ?? ''
  const [cachedBrief, cachedDetailed] = markId
    ? await Promise.all([
        findCachedLookup(markId, 'brief'),
        findCachedLookup(markId, 'detailed'),
      ])
    : [undefined, undefined]
  const visible = visibleCardText()
  emit(
    'deeper',
    buildDeeperLookupPrompt({
      passage: props.sourceText,
      language: await resolveReplyLanguage(),
      uiLanguage: language.value,
      briefLookup: detail.value === 'brief' ? visible || cachedBrief : cachedBrief,
      detailedLookup: detail.value === 'detailed' ? visible || cachedDetailed : cachedDetailed,
      ...bookContext(),
    }),
  )
}

onMounted(async () => {
  await requestLayout()
  void refreshSpeakVoice()
  const prefs = await loadLookupWordPrefs()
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
  await runLookup()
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
      : detailOpen
        ? 'overflow-visible'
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
      <div class="flex items-center justify-between gap-3 px-3 py-2">
        <span class="flex min-w-0 items-center gap-0.5">
          <span class="min-w-0 text-sm">
            {{ t('reader.lookupWordDetail', 'Default detail') }}
          </span>
          <PopoverRoot>
            <PopoverTrigger as-child>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                class="-m-1 size-8 shrink-0 text-muted-foreground"
                :aria-label="t('reader.lookupWordDetail', 'Default detail')"
              >
                <CircleHelp class="size-3.5" :stroke-width="1.5" />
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
                  <span class="text-foreground">{{ t('reader.lookupWordBrief', 'Brief') }}</span>{{ t('reader.lookupWordDetailBriefHint', ': Gives this sense and how it is used in the sentence.') }}
                </p>
                <p class="m-0 mt-1">
                  <span class="text-foreground">{{ t('reader.lookupWordDetailed', 'Detailed') }}</span>{{ t('reader.lookupWordDetailDetailedHint', ': Adds why this word is used here, plus a short example or its tone.') }}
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
            {{ t('reader.lookupWordFurther', 'A bit more') }}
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
                  :aria-label="t('reader.lookupWordDeeper', 'Learn more')"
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
                      {{ t('reader.lookupWordDeeper', 'Learn more') }}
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
          {{ t('reader.lookupWordDeeper', 'Learn more') }}
        </Button>
        </template>
      </div>
    </div>
  </div>
</template>
