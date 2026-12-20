<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { EventNames, Language, type Reader } from '@foxycape/core/kernal'
import { ChevronLeft, ChevronsUpDown, Copy, Languages, RefreshCw, Settings, Share2 } from '@lucide/vue'
import { resolveInuseModelLabel } from '@/ai/chat/aiPrefs'
import { useModelProvider } from '@/ai/llm'
import { useLocale } from '@/i18n'
import StackedChoiceButton from '@/components/reader-chrome/settings/StackedChoiceButton.vue'
import { Button } from '@/components/ui/button'
import { useDismissOnOutside } from '@/composables'
import type { ITranslateMarker } from '@/services/translator/ITranslateMarker'
import { getHostContext, hasHostContext } from '@/hostContext'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import {
  AiPlatformName,
  EdgeMTPlatformName,
  useSelectionTranslate,
  useTranslator,
  type TranslateMark,
  type TranslateQuality,
  type AiTranslatorContextDeps,
} from '@/services/translator'
import TranslateLanguagePanel from './TranslateLanguagePanel.vue'
import { formatStoredReadingBackground } from '@/fulltext-translate/readingBackground/readingBackground'

const props = defineProps<{
  translatorDeps: AiTranslatorContextDeps
  reader: Reader
  sourceText: string
  anchor?: TranslateMark | null
  getTranslateMarker?: () => ITranslateMarker | undefined
  getTranslationHint?: () => string | undefined | Promise<string | undefined>
}>()

const emit = defineEmits<{
  back: []
  layout: []
  openList: []
  openModelSettings: []
  share: [translatedText: string]
}>()

const { t } = useLocale()
const view = ref<'main' | 'language' | 'settings'>('main')
const engineOpen = ref(false)
const qualityOpen = ref(false)
const engineTriggerEl = ref<HTMLElement | null>(null)
const engineMenuEl = ref<HTMLElement | null>(null)
const qualityTriggerEl = ref<HTMLElement | null>(null)
const qualityMenuEl = ref<HTMLElement | null>(null)
const translateCount = ref(0)
let countSeq = 0
const historyHandlers: {
  persistHistory: (input: {
    engine: string
    targetLanguage: string
    translatedText: string
  }) => Promise<void>
  loadHistory: (input: { engine: string; targetLanguage: string }) => Promise<string | undefined>
} = {
  persistHistory: async () => {},
  loadHistory: async () => undefined,
}

const { storage, locale } = props.translatorDeps

const {
  type,
  targetLanguage,
  quality,
  languages,
  translatedText,
  isLoading,
  errorMessage,
  inuseModel,
  isReady,
  initialize,
  translate,
  setEngine,
  setTargetLanguage,
  setQuality,
} = useSelectionTranslate(
  {
    kv: storage.kv,
    getTranslator: (engine) => useTranslator(props.translatorDeps, engine),
    getUiLanguage: () => locale.getCurrentLanguage() || 'en',
    getInuseModel: async () => {
      const deps = props.translatorDeps
      return useModelProvider(
        { kv: deps.storage.kv, account: deps.account, locale: deps.locale },
        deps.events,
      ).getInuseModel()
    },
  },
  historyHandlers,
)

historyHandlers.persistHistory = async (input) => {
  const marker = props.getTranslateMarker?.()
  const mark = props.anchor
  if (!marker || !mark) {
    return
  }
  try {
    const language =
      languages.value.find((item) => item.code === input.targetLanguage) ??
      new Language(input.targetLanguage, input.targetLanguage)
    await marker.upsertRecord({
      mark,
      engine: input.engine,
      language,
      translatedText: input.translatedText,
    })
  } catch (error) {
    props.reader.loggerFactory
      .getLogger('TranslatePanel')
      .warn('Failed to persist translation history', error)
  }
}

historyHandlers.loadHistory = async (input) => {
  const marker = props.getTranslateMarker?.()
  const markId = props.anchor?.markId
  if (!marker || !markId) {
    return undefined
  }
  try {
    const record = await marker.findRecord(markId, input.engine, input.targetLanguage)
    return record?.translatedText
  } catch (error) {
    props.reader.loggerFactory
      .getLogger('TranslatePanel')
      .warn('Failed to load translation history', error)
    return undefined
  }
}

const targetLanguageLabel = computed(() => {
  const lang = languages.value.find((item) => item.code === targetLanguage.value)
  return lang?.title || targetLanguage.value
})

const inuseModelLabel = ref('')

const refreshModelLabel = async () => {
  if (type.value !== AiPlatformName) {
    inuseModelLabel.value = ''
    return
  }
  try {
    const deps = props.translatorDeps
    inuseModelLabel.value = await resolveInuseModelLabel(
      { kv: deps.storage.kv, account: deps.account, locale: deps.locale },
      deps.events,
    )
  } catch {
    inuseModelLabel.value = inuseModel.value?.model || ''
  }
}

const engineOptions = computed(() => [
  { value: EdgeMTPlatformName, label: t('reader.microsoft', 'Microsoft') },
  { value: AiPlatformName, label: t('reader.ai', 'AI') },
])

const engineLabel = computed(
  () => engineOptions.value.find((option) => option.value === type.value)?.label ?? type.value,
)

const qualityOptions = computed(() => [
  { value: 'low' as const, label: t('reader.translateSpeedFirst', 'Speed first') },
  { value: 'medium' as const, label: t('reader.translateQualityFirst', 'Quality first') },
])

const selectedQuality = computed(() => (quality.value === 'medium' ? 'medium' : 'low'))

const qualityLabel = computed(
  () =>
    qualityOptions.value.find((option) => option.value === selectedQuality.value)?.label ??
    selectedQuality.value,
)

const qualityHint = computed(() =>
  selectedQuality.value === 'medium'
    ? t(
        'reader.fulltextTranslateQualityQualityHint',
        'Quality first is closer to a professional translator. It is slower, better for specialist documents, and uses more tokens.',
      )
    : t(
        'reader.fulltextTranslateQualitySpeedHint',
        'Speed first already produces a fairly accurate, fluent translation, and suits most reading.',
      ),
)

useDismissOnOutside({
  isOpen: engineOpen,
  getRoots: () => [engineTriggerEl.value, engineMenuEl.value],
  onDismiss: () => {
    engineOpen.value = false
  },
})

useDismissOnOutside({
  isOpen: qualityOpen,
  getRoots: () => [qualityTriggerEl.value, qualityMenuEl.value],
  onDismiss: () => {
    qualityOpen.value = false
  },
})

const resolveTranslationHint = async () => {
  const hint = (await props.getTranslationHint?.())?.trim() ?? ''
  if (type.value !== AiPlatformName) {
    return hint || undefined
  }
  const background = await formatStoredReadingBackground(
    hasHostContext() ? getHostContext() : undefined,
    props.reader.context?.id,
  )
  const combined = [hint, background].filter(Boolean).join('\n\n')
  return combined || undefined
}

const refreshTranslateCount = async () => {
  const marker = props.getTranslateMarker?.()
  const seq = ++countSeq
  if (!marker) {
    translateCount.value = 0
    return
  }
  try {
    const marks = await marker.getMarks()
    if (seq !== countSeq) {
      return
    }
    translateCount.value = marks.length
  } catch (error) {
    if (seq !== countSeq) {
      return
    }
    translateCount.value = 0
    props.reader.loggerFactory
      .getLogger('TranslatePanel')
      .warn('Failed to load translation count', error)
  }
}

const onTranslateDataChange = (payload: { dataType?: string }) => {
  if (payload?.dataType !== 'translate') {
    return
  }
  void refreshTranslateCount()
}

const requestLayout = async () => {
  await nextTick()
  emit('layout')
}

const runTranslate = async () => {
  const hint = await resolveTranslationHint()
  await translate(props.sourceText, hint, quality.value)
  await requestLayout()
}

onMounted(async () => {
  props.reader.events.on(EventNames.DataChange, onTranslateDataChange)
  await requestLayout()
  await initialize()
  await requestLayout()
  await Promise.all([runTranslate(), refreshTranslateCount()])
})

onBeforeUnmount(() => {
  props.reader.events.off(EventNames.DataChange, onTranslateDataChange)
})

watch(
  () => props.sourceText,
  async (text, prev) => {
    if (!isReady.value || text === prev) {
      return
    }
    await runTranslate()
  },
)

watch(view, () => {
  void requestLayout()
})

watch([isReady, type, inuseModel], () => {
  void refreshModelLabel()
})

const onBack = () => {
  engineOpen.value = false
  qualityOpen.value = false
  if (view.value === 'language' || view.value === 'settings') {
    view.value = 'main'
    return
  }
  emit('back')
}

const onPickLanguage = async (code: string) => {
  view.value = 'main'
  const hint = await resolveTranslationHint()
  await setTargetLanguage(code, props.sourceText, hint, quality.value)
  await requestLayout()
}

const toggleEngineMenu = () => {
  qualityOpen.value = false
  engineOpen.value = !engineOpen.value
}

const openSettings = () => {
  engineOpen.value = false
  qualityOpen.value = false
  view.value = 'settings'
  void refreshModelLabel()
}

const toggleQualityMenu = () => {
  qualityOpen.value = !qualityOpen.value
  void requestLayout()
}

const onSelectEngine = async (nextType: string) => {
  engineOpen.value = false
  const hint = await resolveTranslationHint()
  await setEngine(nextType, props.sourceText, hint, quality.value)
  await requestLayout()
}

const onSelectQuality = async (nextQuality: TranslateQuality) => {
  qualityOpen.value = false
  if (quality.value === nextQuality) {
    void requestLayout()
    return
  }
  await setQuality(nextQuality)
  const hint = await resolveTranslationHint()
  await translate(props.sourceText, hint, quality.value, true)
  await requestLayout()
}

const openModelSettings = () => {
  qualityOpen.value = false
  emit('openModelSettings')
}

const openLanguagePanel = () => {
  engineOpen.value = false
  qualityOpen.value = false
  view.value = 'language'
}

const copyText = async () => {
  const text = translatedText.value.trim()
  if (!text) {
    return
  }
  try {
    await getHostContext().clipboard.writeText(text)
  } catch {
    return
  }
  props.reader.notifier?.info(t('reader.copySuccess', 'Copied to clipboard'))
}

const openTranslateList = () => {
  emit('openList')
}
</script>

<template>
  <div
    data-translate-panel
    class="flex max-h-[min(70vh,480px,var(--mark-panel-max-h,70vh))] w-full max-w-full min-w-0 flex-col rounded-xl border border-border bg-popover text-popover-foreground shadow-md"
    :class="engineOpen || qualityOpen ? 'overflow-visible' : 'overflow-hidden'"
    @pointerdown.stop
  >
    <TranslateLanguagePanel
      v-if="view === 'language'"
      :languages="languages"
      :current-code="targetLanguage"
      @back="onBack"
      @pick="onPickLanguage"
      @layout="emit('layout')"
    />

    <div
      v-else-if="view === 'settings'"
      class="flex w-full flex-col"
      :class="qualityOpen ? 'overflow-visible' : 'overflow-hidden'"
    >
      <div class="grid min-h-10 grid-cols-[1fr_auto_1fr] items-center gap-1 px-3 py-1">
        <div class="flex items-center">
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            class="size-8"
            :aria-label="t('reader.back', 'Back')"
            :title="t('reader.back', 'Back')"
            @click.stop="onBack"
          >
            <ChevronLeft class="size-4 rtl:-scale-x-100" />
          </Button>
        </div>
        <span class="text-center text-sm font-normal leading-[1.4]">
          {{ t('reader.translateSettings', 'Translation settings') }}
        </span>
        <div class="flex items-center justify-end" />
      </div>
      <div class="flex flex-col px-1.5 pb-2">
        <div class="flex items-center justify-between gap-3 px-2.5 py-1.5">
          <span class="min-w-0">
            <span class="block text-sm">
              {{ t('reader.translateQuality', 'Translation quality') }}
            </span>
            <span class="mt-0.5 block text-xs leading-snug text-muted-foreground">
              {{ qualityHint }}
            </span>
          </span>
          <div class="relative shrink-0">
            <button
              ref="qualityTriggerEl"
              type="button"
              class="inline-flex h-7 min-w-0 items-center justify-center gap-0.5 rounded-md bg-brand-primary px-2 text-xs text-white hover:bg-brand-primary/90"
              :title="t('reader.translateQuality', 'Translation quality')"
              :aria-expanded="qualityOpen"
              @click.stop="toggleQualityMenu"
            >
              <span class="min-w-0 whitespace-nowrap">{{ qualityLabel }}</span>
              <ChevronsUpDown class="size-3 shrink-0 text-white" />
            </button>
            <Transition name="pop-scale">
              <div
                v-if="qualityOpen"
                ref="qualityMenuEl"
                class="pop-scale pop-origin-top-end absolute end-0 top-full z-30 mt-0.5 flex w-max min-w-24 flex-col gap-1 overflow-hidden rounded-md border border-border bg-popover py-2 px-3 shadow-md"
                @pointerdown.stop
              >
                <button
                  v-for="option in qualityOptions"
                  :key="option.value"
                  type="button"
                  class="flex w-full whitespace-nowrap rounded-md px-2 py-1.5 text-start text-xs hover:bg-accent"
                  :class="selectedQuality === option.value ? 'bg-accent' : ''"
                  :aria-selected="selectedQuality === option.value"
                  @click.stop="onSelectQuality(option.value)"
                >
                  {{ option.label }}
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
      </div>
    </div>

    <template v-else>
      <div class="relative z-20" :aria-busy="isLoading">
        <div class="flex min-h-10 items-center px-2 py-1">
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            class="size-8 shrink-0 text-muted-foreground"
            :aria-label="t('reader.backToToolbar', 'Back')"
            :title="t('reader.backToToolbar', 'Back')"
            @click.stop="onBack"
          >
            <ChevronLeft class="size-4 rtl:-scale-x-100" />
          </Button>

          <div class="flex min-w-0 flex-1 items-center gap-1 px-0.5">
            <div class="relative min-w-0 flex-1">
              <div class="flex h-7 min-w-0 items-center rounded-md text-xs text-muted-foreground">
                <button
                  ref="engineTriggerEl"
                  type="button"
                  class="inline-flex h-7 min-w-0  items-center justify-center gap-0.5 rounded-md px-1.5 hover:bg-accent"
                  :title="
                    inuseModelLabel || t('reader.chooseTranslateEngine', 'Choose translation engine')
                  "
                  :aria-expanded="engineOpen"
                  @click.stop="toggleEngineMenu"
                >
                  <span class="min-w-0 truncate">{{ engineLabel }}</span>
                  <ChevronsUpDown class="size-3 shrink-0 opacity-70" />
                </button>
                <button
                  v-if="type === AiPlatformName"
                  type="button"
                  class="inline-flex size-8 shrink-0 items-center justify-center rounded-md hover:bg-accent"
                  :title="t('reader.translateSettings', 'Translation settings')"
                  :aria-label="t('reader.translateSettings', 'Translation settings')"
                  @click.stop="openSettings"
                >
                  <Settings class="size-3.5" />
                </button>
              </div>
              <Transition name="pop-scale">
              <div
                v-if="engineOpen"
                ref="engineMenuEl"
                class="pop-scale pop-origin-top-start absolute start-0 top-full z-20 mt-0.5 flex w-max min-w-24 flex-col gap-1 overflow-hidden rounded-md border border-border bg-popover py-2 px-3 shadow-md"
                @pointerdown.stop
              >
                <button
                  v-for="option in engineOptions"
                  :key="option.value"
                  type="button"
                  class="flex w-full whitespace-nowrap rounded-md px-2 py-1.5 text-start text-xs hover:bg-accent"
                  :class="type === option.value ? 'bg-accent' : ''"
                  :aria-selected="type === option.value"
                  @click.stop="onSelectEngine(option.value)"
                >
                  {{ option.label }}
                </button>
              </div>
              </Transition>
            </div>

            <button
              type="button"
              class="inline-flex h-7 min-w-0 flex-1 items-center justify-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-accent"
              :title="t('reader.translateTargetLanguage', 'Target language')"
              @click.stop="openLanguagePanel"
            >
              <Languages class="size-3.5 shrink-0 opacity-70" />
              <span class="min-w-0 truncate">{{ targetLanguageLabel }}</span>
            </button>
          </div>

          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            class="size-8 shrink-0 text-muted-foreground"
            :disabled="!translatedText"
            :aria-label="t('reader.copyTranslatedText', 'Copy translation')"
            :title="t('reader.copyTranslatedText', 'Copy translation')"
            @click.stop="copyText"
          >
            <Copy class="size-3.5" />
          </Button>
        </div>
        <div
          v-if="isLoading"
          class="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden"
          role="status"
          :aria-label="t('reader.translating', 'Translating')"
        >
          <div class="translate-progress-bar h-full w-1/3 rounded-full bg-primary" />
        </div>
      </div>

      <div class="relative min-h-16 max-h-40 overflow-auto px-3 pb-2 pt-2" :class="THIN_SCROLLBAR_CLASS">
        <p v-if="errorMessage" class="m-0 rounded-md bg-destructive/10 px-2 py-1.5 text-[13px] text-black dark:text-popover-foreground">
          {{ errorMessage }}
        </p>
        <p
          v-else-if="translatedText"
          class="m-0 text-sm leading-normal whitespace-pre-wrap break-words [overflow-wrap:anywhere] select-text"
        >
          {{ translatedText }}
        </p>
        <p v-else class="m-0 text-[13px] text-muted-foreground">
          {{ t('reader.translateEmpty', 'No translation yet') }}
        </p>
      </div>
      <div class="flex items-center gap-2 px-3 py-1.5">
        <Button
          v-if="errorMessage"
          type="button"
          size="xs"
          class="px-3 leading-none"
          :disabled="isLoading"
          @click.stop="runTranslate"
        >
          <RefreshCw class="size-3" />
          {{ t('reader.retry', 'Retry') }}
        </Button>
        <div class="ms-auto flex items-center gap-2">
          <Button
            v-if="!errorMessage"
            type="button"
            size="icon-sm"
            variant="ghost"
            class="size-8 text-muted-foreground"
            :disabled="isLoading || !translatedText"
            :aria-label="t('reader.share', 'Share')"
            :title="t('reader.share', 'Share')"
            @click.stop="emit('share', translatedText)"
          >
            <Share2 class="size-3.5" />
          </Button>
          <button
            v-if="translateCount > 0"
            type="button"
            class="text-xs text-muted-foreground hover:text-foreground"
            :title="t('reader.openTranslateList', 'Open translation list')"
            @click.stop="openTranslateList"
          >
            {{ t('reader.existingTranslateCount', 'Already have {count} translations', { count: translateCount }) }}
          </button>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.translate-progress-bar {
  animation: translate-progress-slide 1s ease-in-out infinite;
}

@keyframes translate-progress-slide {
  0% {
    transform: translateX(-120%);
  }
  100% {
    transform: translateX(320%);
  }
}

[dir='rtl'] .translate-progress-bar {
  animation-name: translate-progress-slide-rtl;
}

@keyframes translate-progress-slide-rtl {
  0% {
    transform: translateX(120%);
  }
  100% {
    transform: translateX(-320%);
  }
}
</style>
