<script setup lang="ts">
import { getHostContext, hasHostContext } from '@/hostContext'
import type { Reader } from '@foxycape/core/kernal'
import type { IOwner } from '@/identity/IOwner'
import type { IMarker } from '@/services/mark/IMarker'
import type { ITtsService } from '@/services/tts/ITtsService'
import type { MarkStyleName } from '@/services/mark/types'
import { computed, inject, nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import { useReaderDismissMask } from '@/composables'
import { BOOK_TEXT_DIR_KEY } from '../textDirection'
import { useLocale } from '@/i18n'
import type { AiDraft } from '@/ai/chat/types'
import type { SpeechLocation } from '@/services/tts/TtsSettings'
import type { ITranslateMarker } from '@/services/translator/ITranslateMarker'
import type { FulltextTextScope } from '@/fulltext-translate'
import { useSettingsStore } from '@/stores'
import { injectToolbarIcons } from './injectToolbarIcons'
import { getDisplayMarkColor, getMarkCheckColor, isSameMarkColor } from './markToolbarColors'
import { useMarkToolbar, type MarkToolbarMotion } from './useMarkToolbar'
import { useToolbarLayoutMotion } from './useToolbarLayoutMotion'
import MarkColorsPanel from './MarkColorsPanel.vue'
import MarkToolbarActions from './MarkToolbarActions.vue'
import MarkToolbarSettingsPanel from './MarkToolbarSettingsPanel.vue'
import TranslatePanel from '../translate/TranslatePanel.vue'
import ExplainPassageCard from '@/components/fulltext/ExplainPassageCard.vue'
import LookupWordCard from '@/components/fulltext/LookupWordCard.vue'
import ShareCardEditor from '@/components/share/ShareCardEditor.vue'
import { generateShareComment } from '@/services/share/card/generateShareComment'
import type { ShareCommentDeps } from '@/services/share/card/generateShareComment'
import type { ShareCardDraft, ShareFontChoice } from '@/services/share/card/types'
import type { AiTranslatorContextDeps } from '@/services/translator'
import { needsExplainAccessChoice } from '@/fulltext-translate/unstuck/explainPassage'
import type { ShareCommentRequest } from '@/services/share/card/generateShareComment'
import { loadAiReplyLanguage } from '@/ai/chat/aiPrefs'

const props = defineProps<{
  translatorDeps: AiTranslatorContextDeps
  ttsService: ITtsService
  owner: IOwner
  reader: Reader
  getMarker: () => IMarker | undefined
  getTranslateMarker?: () => ITranslateMarker | undefined
  getTranslationHint?: () => string | undefined | Promise<string | undefined>
  getTtsTextScope?: () => FulltextTextScope
  hostEl: HTMLElement
}>()

const explainAccessChoice = () => {
  const deps = props.translatorDeps
  return needsExplainAccessChoice(
    {
      kv: deps.storage.kv,
      account: deps.account,
      locale: deps.locale,
      isLoggedIn: deps.isLoggedIn,
      modelProvider: deps.modelProvider as import('@/ai/llm/model/ILlmModelProvider').ILlmModelProvider,
    },
    deps.events,
  )
}

const shareComment = (input: ShareCommentRequest) => {
  const deps = props.translatorDeps
  return generateShareComment(
    {
      httpClient: deps.httpClient,
      storage: deps.storage,
      events: deps.events,
      llm: deps.llm as ShareCommentDeps['llm'],
      modelProvider: deps.modelProvider as ShareCommentDeps['modelProvider'],
      getReplyLanguage: () =>
        loadAiReplyLanguage({
          httpClient: deps.httpClient,
          storage: deps.storage,
          locale: deps.locale,
        }),
    },
    input,
  )
}

const emit = defineEmits<{
  openTranslates: []
  openNote: [markId: string]
  openAi: [draft: AiDraft]
  openModelSettings: []
  openLanguageSettings: []
  speakFromHere: [location: SpeechLocation]
  needAiAccess: []
  explainQuotaExhausted: []
}>()

const { t } = useLocale()
const chromeTextDir = inject(BOOK_TEXT_DIR_KEY, computed(() => 'ltr' as const))
const settings = useSettingsStore()
const hostElRef = shallowRef<HTMLElement | null>(props.hostEl)
const mountEl = computed(() => props.reader.getRootContainer() ?? props.hostEl)
const toolbarVisibilityKey = computed(() =>
  [
    settings.reader.displayMarkPenInToolbar,
    settings.reader.displayWavyInToolbar,
    settings.reader.displayUnderlineInToolbar,
    settings.reader.displayNoteInToolbar,
    settings.reader.displayTtsInToolbar,
    settings.reader.displayTranslateInToolbar,
    settings.reader.displayExplainPassageInToolbar,
    settings.reader.displayLookupWordInToolbar,
    settings.reader.displayAiInToolbar,
  ].join(','),
)
const isPositioned = ref(false)
const enterClass = ref('')
const moreMenuOpen = ref(false)

const motion: MarkToolbarMotion = {
  capture: () => {},
  play: () => {},
  prepareEnter: () => {
    isPositioned.value = false
    enterClass.value = ''
  },
  enter: () => {
    isPositioned.value = true
    enterClass.value = 'origin-center animate-pop-from-center'
  },
  resetEnter: () => {
    isPositioned.value = false
    enterClass.value = ''
  },
}

onMounted(() => {
  injectToolbarIcons(document)
  injectToolbarIcons(props.hostEl.ownerDocument)
})

const {
  state,
  toolbarEl,
  hide,
  drawline,
  removeMark,
  setColor,
  pickMoreColor,
  openColorsPanel,
  backFromColors,
  openSettingsPanel,
  backFromSettings,
  onToolbarPointerDown,
  labels,
  copyText,
  readShareSource,
  openNotesList,
  openTranslate,
  backFromTranslate,
  openAi,
  openExplain,
  backFromExplain,
  openExplainDeeper,
  openLookup,
  backFromLookup,
  openLookupDeeper,
  speakFromHere,
  repositionIfVisible,
  readReadingFont,
} = useMarkToolbar({
  reader: props.reader,
  getMarker: props.getMarker,
  getTranslateMarker: props.getTranslateMarker,
  hostEl: hostElRef,
  t,
  motion,
  onOpenAi: (draft) => emit('openAi', draft),
  onSpeakFromHere: (location) => emit('speakFromHere', location),
  getTtsTextScope: props.getTtsTextScope,
  kv: hasHostContext() ? getHostContext().storage.kv : undefined,
  clipboard: hasHostContext() ? getHostContext().clipboard : undefined,
  setSystemMenuDisabled: hasHostContext() ? getHostContext().setSystemMenuDisabled : undefined,
  explainPorts: hasHostContext()
    ? { storage: getHostContext().storage, owner: getHostContext().owner }
    : undefined,
})

const {
  capture: captureToolbarLayout,
  play: playToolbarLayout,
  reset: resetToolbarLayout,
} = useToolbarLayoutMotion({
  toolbarEl,
  isVisible: () => state.visible,
  reposition: repositionIfVisible,
})

motion.capture = captureToolbarLayout
motion.play = (reuseAnchor = false) => playToolbarLayout(reuseAnchor)
motion.resetEnter = () => {
  isPositioned.value = false
  enterClass.value = ''
  resetToolbarLayout()
}

const hasOpenedColors = ref(false)
const hasOpenedTranslate = ref(false)
const hasOpenedExplain = ref(false)
const hasOpenedLookup = ref(false)
const hasOpenedSettings = ref(false)

const isPanelMode = computed(
  () =>
    state.panelMode === 'colors' ||
    state.panelMode === 'translate' ||
    state.panelMode === 'explain' ||
    state.panelMode === 'lookup' ||
    state.panelMode === 'settings',
)

const toolbarClass = computed(() => [
  'pointer-events-auto absolute z-50 flex min-w-0 max-w-[96%] select-none flex-col items-center gap-2 text-popover-foreground',
  isPanelMode.value ? 'w-[min(350px,92vw)]' : 'w-fit',
  isPositioned.value ? '' : 'invisible pointer-events-none',
  enterClass.value,
])

const onEnterAnimationEnd = (event: AnimationEvent) => {
  if (event.target !== event.currentTarget) {
    return
  }
  if (!enterClass.value) {
    return
  }
  enterClass.value = ''
}

const showToolbarActions = computed(
  () =>
    state.panelMode !== 'translate' &&
    state.panelMode !== 'explain' &&
    state.panelMode !== 'lookup' &&
    state.panelMode !== 'settings',
)

const closeToolbarDismissMask = () => {
  if (moreMenuOpen.value && state.panelMode === 'toolbar') {
    moreMenuOpen.value = false
    return
  }
  moreMenuOpen.value = false
  if (state.panelMode !== 'toolbar') {
    hide(true)
  }
}

useReaderDismissMask(
  () => state.visible && (state.panelMode !== 'toolbar' || moreMenuOpen.value),
  closeToolbarDismissMask,
)

watch(
  () => state.panelMode,
  (mode) => {
    if (mode === 'colors') {
      hasOpenedColors.value = true
    }
    if (mode === 'translate') {
      hasOpenedTranslate.value = true
    }
    if (mode === 'explain') {
      hasOpenedExplain.value = true
    }
    if (mode === 'lookup') {
      hasOpenedLookup.value = true
    }
    if (mode === 'settings') {
      hasOpenedSettings.value = true
    }
  },
)

const onStyleClick = async (styleName: MarkStyleName) => {
  await drawline(styleName)
}

const isColorActive = (color: string) => isSameMarkColor(state.activeColor, color)

const onPanelLayout = () => {
  playToolbarLayout(true)
}

const onOpenNotes = async () => {
  const markId = await openNotesList()
  if (!markId) {
    return
  }
  hide(true)
  emit('openNote', markId)
}

const onOpenColors = async () => {
  captureToolbarLayout()
  hasOpenedColors.value = true
  await openColorsPanel()
  await nextTick()
  playToolbarLayout(true)
}

const onBackFromColors = async () => {
  captureToolbarLayout()
  await backFromColors()
  await nextTick()
  playToolbarLayout(true)
}

const onOpenTranslate = async () => {
  if (state.panelMode === 'translate') {
    return
  }
  captureToolbarLayout()
  const alreadyMounted = hasOpenedTranslate.value
  const opened = await openTranslate()
  if (!opened) {
    playToolbarLayout(true)
    return
  }
  hasOpenedTranslate.value = true
  if (alreadyMounted) {
    await nextTick()
    playToolbarLayout(true)
  }
}

const onBackFromTranslate = async () => {
  captureToolbarLayout()
  await backFromTranslate()
  await nextTick()
  playToolbarLayout(true)
}

const MORE_MENU_DISMISS_TIMEOUT_MS = 280

const waitForMoreMenuDismissed = async () => {
  await nextTick()
  const root = mountEl.value
  if (!(root instanceof HTMLElement) || !root.querySelector('[data-mark-toolbar-overlay]')) {
    return
  }
  await new Promise<void>((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) {
        return
      }
      settled = true
      observer.disconnect()
      window.clearTimeout(timer)
      resolve()
    }
    const observer = new MutationObserver(() => {
      if (!root.querySelector('[data-mark-toolbar-overlay]')) {
        finish()
      }
    })
    observer.observe(root, { childList: true, subtree: true })
    const timer = window.setTimeout(finish, MORE_MENU_DISMISS_TIMEOUT_MS)
  })
}

const canOpenSettingsFrom = (mode: typeof state.panelMode) =>
  mode === 'toolbar' || mode === 'colors'

const onOpenSettings = async () => {
  if (state.panelMode === 'settings') {
    return
  }
  moreMenuOpen.value = false
  await waitForMoreMenuDismissed()
  if (!state.visible || !canOpenSettingsFrom(state.panelMode)) {
    return
  }
  captureToolbarLayout()
  hasOpenedSettings.value = true
  openSettingsPanel()
  await nextTick()
  playToolbarLayout(true)
}

const onBackFromSettings = async () => {
  captureToolbarLayout()
  backFromSettings()
  await nextTick()
  playToolbarLayout(true)
}

const onOpenTranslateList = () => {
  hide()
  emit('openTranslates')
}

const shareOpen = ref(false)
const shareDraft = ref<ShareCardDraft | null>(null)
const shareInitialFont = ref<ShareFontChoice | undefined>()

const bookTitleOf = () => props.reader.context?.getTitle?.()?.trim() || ''

const readingFont = async (): Promise<ShareFontChoice | undefined> => {
  const font = await readReadingFont()
  if (!font?.name || font.isDefault || font.name === 'default') {
    return undefined
  }
  return {
    name: font.name,
    title: font.title?.trim() || font.name,
    family: font.family,
  }
}

const openShareCard = async (draft: ShareCardDraft) => {
  if (!draft.sourceText.trim()) {
    props.reader.notifier?.info(t('reader.noTextToShare', 'There is no text to share.'))
    return
  }
  shareInitialFont.value = await readingFont()
  shareDraft.value = draft
  shareOpen.value = true
}

const onShareNotify = (payload: { level: 'success' | 'error'; message: string }) => {
  props.reader.notifier?.[payload.level](payload.message)
}

const onShareSelection = async () => {
  const source = await readShareSource()
  openShareCard({
    sourceText: source.sourceText,
    bookTitle: source.bookTitle,
    resultKind: null,
    resultText: '',
  })
}

const onShareTranslate = (translatedText: string) => {
  openShareCard({
    sourceText: state.translateSourceText,
    bookTitle: bookTitleOf(),
    resultKind: 'translate',
    resultText: translatedText,
  })
}

const onShareExplain = (explainedText: string) => {
  openShareCard({
    sourceText: state.explainSourceText,
    bookTitle: state.explainBook?.bookTitle || bookTitleOf(),
    resultKind: 'explain',
    resultText: explainedText,
  })
}

const onShareLookup = (lookupText: string) => {
  openShareCard({
    sourceText: state.lookupSourceText,
    bookTitle: state.lookupBook?.bookTitle || bookTitleOf(),
    resultKind: 'lookup',
    resultText: lookupText,
  })
}

const onOpenAi = async () => {
  await openAi()
}

const onOpenExplain = async () => {
  if (state.panelMode === 'explain') {
    return
  }
  if (await explainAccessChoice()) {
    hide(true)
    emit('needAiAccess')
    return
  }
  captureToolbarLayout()
  const alreadyMounted = hasOpenedExplain.value
  const opened = await openExplain()
  if (!opened) {
    playToolbarLayout(true)
    return
  }
  hasOpenedExplain.value = true
  if (alreadyMounted) {
    await nextTick()
    playToolbarLayout(true)
  }
}

const onBackFromExplain = async () => {
  captureToolbarLayout()
  await backFromExplain()
  await nextTick()
  playToolbarLayout(true)
}

const onDeeperFromExplain = (prompt: string) => {
  openExplainDeeper(prompt)
}

const onExplainQuotaExhausted = () => {
  hide(true)
  emit('explainQuotaExhausted')
}

const onOpenLookup = async () => {
  if (state.panelMode === 'lookup') {
    return
  }
  if (await explainAccessChoice()) {
    hide(true)
    emit('needAiAccess')
    return
  }
  captureToolbarLayout()
  const alreadyMounted = hasOpenedLookup.value
  const opened = await openLookup()
  if (!opened) {
    playToolbarLayout(true)
    return
  }
  hasOpenedLookup.value = true
  if (alreadyMounted) {
    await nextTick()
    playToolbarLayout(true)
  }
}

const onBackFromLookup = async () => {
  captureToolbarLayout()
  await backFromLookup()
  await nextTick()
  playToolbarLayout(true)
}

const onDeeperFromLookup = (prompt: string) => {
  openLookupDeeper(prompt)
}

const onPickMoreColor = async (color: string) => {
  captureToolbarLayout()
  await pickMoreColor(color)
  await nextTick()
  playToolbarLayout(true)
}

watch(toolbarVisibilityKey, async () => {
  if (!state.visible || !showToolbarActions.value) {
    return
  }
  captureToolbarLayout()
  await nextTick()
  playToolbarLayout(true)
})
</script>

<template>
  <Teleport :to="mountEl">
    <div
      v-show="state.visible"
      ref="toolbarEl"
      data-mark-toolbar
      :dir="chromeTextDir"
      :class="toolbarClass"
      :style="{ left: `${state.left}px`, top: `${state.top}px` }"
      @pointerdown.capture="onToolbarPointerDown"
      @animationend="onEnterAnimationEnd"
    >
      <MarkColorsPanel
        v-if="hasOpenedColors"
        v-show="state.panelMode === 'colors'"
        :active-color="state.activeColor"
        @back="onBackFromColors"
        @pick="onPickMoreColor"
      />

      <MarkToolbarSettingsPanel
        v-if="hasOpenedSettings"
        v-show="state.panelMode === 'settings'"
        :labels="labels"
        @back="onBackFromSettings"
      />

      <TranslatePanel
        v-if="hasOpenedTranslate && state.translateSourceText"
        v-show="state.panelMode === 'translate'"
        :key="state.translateSourceText"
        :translator-deps="translatorDeps"
        :reader="reader"
        :source-text="state.translateSourceText"
        :anchor="state.translateAnchor"
        :get-translate-marker="getTranslateMarker"
        :get-translation-hint="getTranslationHint"
        @back="onBackFromTranslate"
        @layout="onPanelLayout"
        @open-list="onOpenTranslateList"
        @open-model-settings="emit('openModelSettings')"
        @share="onShareTranslate"
      />

      <ExplainPassageCard
        v-if="hasOpenedExplain && state.explainSourceText"
        v-show="state.panelMode === 'explain'"
        :key="`${state.explainMarkId}|${state.explainSourceText}`"
        :translator-deps="translatorDeps"
        :owner="owner"
        :source-text="state.explainSourceText"
        :mark-id="state.explainMarkId"
        :simple-id="state.explainSimpleId"
        :citation="state.explainCitation"
        :reader="reader"
        :book-title="state.explainBook?.bookTitle"
        :author="state.explainBook?.author"
        :chapter-title="state.explainBook?.chapterTitle"
        :book-language="state.explainBook?.bookLanguage"
        :abstract="state.explainBook?.abstract"
        :background-info="state.explainBook?.backgroundInfo"
        :nearby-text="state.explainBook?.nearbyText"
        :current-sentence="state.explainBook?.currentSentence"
        :active="state.panelMode === 'explain'"
        @back="onBackFromExplain"
        @deeper="onDeeperFromExplain"
        @layout="onPanelLayout"
        @quota-exhausted="onExplainQuotaExhausted"
        @open-model-settings="emit('openModelSettings')"
        @open-language-settings="emit('openLanguageSettings')"
        @share="onShareExplain"
      />

      <LookupWordCard
        v-if="hasOpenedLookup && state.lookupSourceText"
        v-show="state.panelMode === 'lookup'"
        :key="`${state.lookupMarkId}|${state.lookupSourceText}`"
        :translator-deps="translatorDeps"
        :tts-service="ttsService"
        :owner="owner"
        :source-text="state.lookupSourceText"
        :mark-id="state.lookupMarkId"
        :simple-id="state.lookupSimpleId"
        :citation="state.lookupCitation"
        :reader="reader"
        :book-title="state.lookupBook?.bookTitle"
        :author="state.lookupBook?.author"
        :chapter-title="state.lookupBook?.chapterTitle"
        :book-language="state.lookupBook?.bookLanguage"
        :abstract="state.lookupBook?.abstract"
        :background-info="state.lookupBook?.backgroundInfo"
        :nearby-text="state.lookupBook?.nearbyText"
        :current-sentence="state.lookupBook?.currentSentence"
        :active="state.panelMode === 'lookup'"
        @back="onBackFromLookup"
        @deeper="onDeeperFromLookup"
        @layout="onPanelLayout"
        @quota-exhausted="onExplainQuotaExhausted"
        @open-model-settings="emit('openModelSettings')"
        @open-language-settings="emit('openLanguageSettings')"
        @share="onShareLookup"
      />

      <div
        v-show="state.panelMode === 'toolbar'"
        class="relative flex w-fit items-center justify-center gap-2.5 rounded-full border border-border bg-popover px-3 py-2 shadow-md"
      >
        <button
          type="button"
          class="-m-1.5 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center border-0 p-0"
          :aria-label="labels.defaultColor()"
          @click.stop="setColor(state.defaultColor)"
        >
          <span
            class="inline-flex size-5 items-center justify-center rounded-full text-[#222]"
            :style="{
              background: getDisplayMarkColor(state.defaultColor),
              color: getMarkCheckColor(state.defaultColor),
            }"
          >
            <svg
              v-if="isColorActive(state.defaultColor)"
              class="size-3.5 shrink-0 fill-current opacity-90"
              viewBox="0 0 1024 1024"
              aria-hidden="true"
            >
              <use href="#icon-check-line" />
            </svg>
          </span>
        </button>

        <button
          v-for="color in state.colors"
          :key="color"
          type="button"
          class="-m-1.5 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center border-0 p-0"
          :aria-label="color"
          @click.stop="setColor(color)"
        >
          <span
            class="inline-flex size-5 items-center justify-center rounded-full text-[#222]"
            :style="{
              background: getDisplayMarkColor(color),
              color: getMarkCheckColor(color),
            }"
          >
            <svg
              v-if="isColorActive(color)"
              class="size-3.5 shrink-0 fill-current opacity-90"
              viewBox="0 0 1024 1024"
              aria-hidden="true"
            >
              <use href="#icon-check-line" />
            </svg>
          </span>
        </button>

        <button
          type="button"
          class="-m-1.5 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center border-0 p-0"
          :aria-label="labels.moreColors()"
          @click.stop="onOpenColors"
        >
          <span class="inline-flex size-5 items-center justify-center rounded-full bg-secondary text-popover-foreground">
            <svg
              class="size-3.5 shrink-0 fill-current opacity-70"
              viewBox="0 0 1024 1024"
              aria-hidden="true"
            >
              <use href="#icon-more" />
            </svg>
          </span>
        </button>
      </div>

      <MarkToolbarActions
        v-show="showToolbarActions"
        v-model:more-open="moreMenuOpen"
        :active-style="state.activeStyle"
        :mark-id="state.markId"
        :labels="labels"
        :show-note-button="true"
        :stretch="isPanelMode"
        :mount-el="mountEl"
        :active="state.visible && showToolbarActions"
        :capture-history="state.panelMode === 'toolbar'"
        @copy="copyText"
        @style-click="onStyleClick"
        @remove="removeMark"
        @open-notes="onOpenNotes"
        @open-translate="onOpenTranslate"
        @open-ai="onOpenAi"
        @explain-passage="onOpenExplain"
        @lookup-word="onOpenLookup"
        @speak-from-here="speakFromHere"
        @open-settings="onOpenSettings"
        @share="onShareSelection"
        @request-hide="hide"
      />
    </div>
  </Teleport>
  <ShareCardEditor
    v-if="shareDraft"
    :open="shareOpen"
    :source-text="shareDraft.sourceText"
    :book-title="shareDraft.bookTitle"
    :result-kind="shareDraft.resultKind"
    :result-text="shareDraft.resultText"
    :initial-font="shareInitialFont"
    :generate-comment="shareComment"
    @close="shareOpen = false"
    @open-model-settings="emit('openModelSettings')"
    @open-language-settings="emit('openLanguageSettings')"
    @notify="onShareNotify"
  />
</template>
