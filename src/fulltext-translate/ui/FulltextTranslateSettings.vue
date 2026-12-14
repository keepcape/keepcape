<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { Language } from '@foxycape/core/kernal'
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { Button } from '@/components/ui/button'
import SettingGroup from '@/components/reader-chrome/settings/SettingGroup.vue'
import { SettingSelect } from '@/components/ui/setting-select'
import TranslateLanguagePanel from '@/components/reader-chrome/translate/TranslateLanguagePanel.vue'
import BookGlossaryPanel from './BookGlossaryPanel.vue'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { AiPlatformName, EdgeMTPlatformName, type TranslateQuality } from '@/services/translator/ITranslator'
import { loadFulltextTranslateLanguages } from '../prefs'
import { createFulltextPrefsHostDeps } from '../createFulltextPrefsHostDeps'
import type { FulltextTranslatePrefs, TranslationDisplayMode, TranslationStyleLevel } from '../types'
import type { FulltextTranslateController } from '../FulltextTranslateController'

const props = defineProps<{
  controller: FulltextTranslateController
  isCompact?: boolean
}>()

const emit = defineEmits<{
  confirmed: []
  closedTranslate: []
  close: []
}>()

const { t } = useLocale()
const view = ref<'main' | 'language' | 'glossary'>('main')

useHistoryLayer(
  () => view.value !== 'main',
  () => {
    view.value = 'main'
  },
)
const languages = ref<Language[]>([])
const draft = ref<FulltextTranslatePrefs>({ ...props.controller.prefs })
const isConfirming = ref(false)
const isClosing = ref(false)

const engineOptions = computed(() => [
  { value: EdgeMTPlatformName, label: t('reader.microsoft', 'Microsoft') },
  { value: AiPlatformName, label: t('reader.ai', 'AI') },
])

const qualityOptions = computed(() => [
  { value: 'low' as const, label: t('reader.translateSpeedFirst', 'Speed first') },
  { value: 'medium' as const, label: t('reader.translateQualityFirst', 'Quality first') },
  // { value: 'high' as const, label: t('reader.translateQualityHigh', 'Highest') },
])

const qualityHint = computed(() =>
  draft.value.quality === 'medium'
    ? t(
        'reader.fulltextTranslateQualityQualityHint',
        'Quality first is closer to a professional translator. It is slower, better for specialist documents, and uses more tokens.',
      )
    : t(
        'reader.fulltextTranslateQualitySpeedHint',
        'Speed first already produces a fairly accurate, fluent translation, and suits most reading.',
      ),
)

const displayModeOptions = computed(() => [
  {
    value: 'internal-comparison' as const,
    label: t('reader.fulltextTranslateComparison', 'Side by side'),
  },
  {
    value: 'only-translation' as const,
    label: t('reader.fulltextTranslateOnly', 'Translation only'),
  },
])

const styleLevelOptions = computed(() => [
  {
    value: 'subtle' as const,
    label: t('reader.fulltextTranslateStyleSubtle', 'Subtle'),
  },
  {
    value: 'standard' as const,
    label: t('reader.fulltextTranslateStyleStandard', 'Standard'),
  },
  {
    value: 'strong' as const,
    label: t('reader.fulltextTranslateStyleStrong', 'Strong'),
  },
])

const currentLanguageLabel = computed(() => {
  const current = languages.value.find((item) => item.code === draft.value.targetLanguage)
  return current?.title || current?.nativeTitle || draft.value.targetLanguage
})

const isEnabled = computed(() => props.controller.enabled)

onMounted(async () => {
  draft.value = {
    ...props.controller.prefs,
    translationDisplayMode: props.controller.enabled
      ? props.controller.prefs.translationDisplayMode
      : 'internal-comparison',
  }
  languages.value = await loadFulltextTranslateLanguages(createFulltextPrefsHostDeps())
})

const applyPatch = async (patch: Partial<FulltextTranslatePrefs>, retranslate = false) => {
  if (!props.controller.enabled) {
    if (patch.quality != null) {
      await props.controller.updatePrefs({ quality: patch.quality })
    }
    return
  }
  await props.controller.updatePrefs(patch, retranslate)
}

const setEngine = (type: string) => {
  if (draft.value.type === type) {
    return
  }
  draft.value = { ...draft.value, type }
  void applyPatch({ type }, true)
}

const setQuality = (quality: string) => {
  const next = quality as TranslateQuality
  if (draft.value.quality === next) {
    return
  }
  draft.value = { ...draft.value, quality: next }
  void applyPatch({ quality: next }, true)
}

const setDisplayMode = (translationDisplayMode: string) => {
  const next = translationDisplayMode as TranslationDisplayMode
  if (draft.value.translationDisplayMode === next) {
    return
  }
  draft.value = { ...draft.value, translationDisplayMode: next }
  void applyPatch({ translationDisplayMode: next })
}

const onPickLanguage = (code: string) => {
  view.value = 'main'
  if (draft.value.targetLanguage === code) {
    return
  }
  draft.value = { ...draft.value, targetLanguage: code }
  void applyPatch({ targetLanguage: code }, true)
}

const setStyleLevel = (translationStyleLevel: string) => {
  const next = translationStyleLevel as TranslationStyleLevel
  if (draft.value.translationStyleLevel === next) {
    return
  }
  draft.value = { ...draft.value, translationStyleLevel: next }
  void applyPatch({ translationStyleLevel: next })
}

const confirm = () => {
  if (isConfirming.value) {
    return
  }
  isConfirming.value = true
  emit('confirmed')
  void props.controller.confirmAndTranslate(draft.value)
}

const closeTranslate = () => {
  if (isClosing.value) {
    return
  }
  isClosing.value = true
  emit('closedTranslate')
  void props.controller.closeFulltextTranslation()
}
</script>

<template>
  <div
    class="flex flex-col overflow-hidden gap-2"
    :class="isCompact
      ? 'min-h-0 w-auto max-w-none flex-1 bg-card'
      : 'max-h-[min(70vh,34rem)] w-85 rounded-xl border bg-background shadow-md'"
    data-id="fulltext-translate-settings"
    @pointerdown.stop
  >
    <TranslateLanguagePanel
      v-if="view === 'language'"
      :languages="languages"
      :current-code="draft.targetLanguage"
      :fill="isCompact"
      @back="view = 'main'"
      @pick="onPickLanguage"
    />
    <BookGlossaryPanel
      v-else-if="view === 'glossary'"
      class="min-h-0 flex-1"
      :class="isCompact ? '' : 'min-h-[min(50vh,22rem)]'"
      :controller="controller"
      @back="view = 'main'"
    />
    <template v-else>
      <div
        class="flex items-center gap-2"
        :class="isCompact ? 'px-2 pb-2 pt-1' : 'px-4 pb-2 pt-3'"
      >
        <Button
          v-if="isCompact"
          type="button"
          size="icon-sm"
          variant="ghost"
          class="size-8 shrink-0 text-muted-foreground hover:text-foreground"
          data-id="fulltext-settings-back"
          :title="t('reader.back', 'Back')"
          :aria-label="t('reader.back', 'Back')"
          @click="emit('close')"
        >
          <ChevronLeft class="size-4 rtl:-scale-x-100" />
        </Button>
        <div class="min-w-0 flex-1 truncate text-sm font-medium">
          {{ t('reader.fulltextTranslate', 'Full-text translate') }}
        </div>
        <!--
        <Button
          type="button"
          size="sm"
          variant="ghost"
          class="h-7 shrink-0 px-2 text-xs font-normal"
          data-id="fulltext-settings-glossary"
          :title="t('reader.glossary', 'Terms')"
          :aria-label="t('reader.glossary', 'Terms')"
          @click="view = 'glossary'"
        >
          {{ t('reader.glossary', 'Terms') }}
        </Button>
        -->
      </div>
      <div
        :class="['min-h-0 flex-1 overflow-y-auto px-2 pb-2 flex flex-col gap-4', THIN_SCROLLBAR_CLASS]"
      >
        <SettingGroup :title="t('reader.fulltextTranslateEngine', 'Engine')">
          <button
            class="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-start"
            type="button"
            @click="view = 'language'"
          >
            <span
              class="min-w-0 max-w-[40%] truncate text-sm"
              :title="t('reader.fulltextTranslateLanguage', 'Target language')"
            >{{ t('reader.fulltextTranslateLanguage', 'Target language') }}</span>
            <span class="inline-flex min-w-0 flex-1 items-center justify-end gap-1 overflow-hidden text-sm text-muted-foreground">
              <span class="min-w-0 truncate" :title="currentLanguageLabel">{{ currentLanguageLabel }}</span>
              <ChevronRight class="size-3.5 shrink-0 opacity-70 rtl:-scale-x-100" />
            </span>
          </button>
          <SettingSelect
            :model-value="draft.type"
            :label="t('reader.translateEngine', 'Translation engine')"
            :description="
              t(
                'reader.fulltextTranslateEngineHint',
                'AI translation usually produces higher-quality results.',
              )
            "
            :options="engineOptions"
            @update:model-value="setEngine"
          />
          <SettingSelect
            v-if="draft.type === AiPlatformName"
            :model-value="draft.quality"
            :label="t('reader.translateQuality', 'Translation quality')"
            :description="qualityHint"
            :options="qualityOptions"
            @update:model-value="setQuality"
          />
        </SettingGroup>
        <SettingGroup
          class="mt-3"
          :title="t('reader.fulltextTranslateDisplay', 'Display')"
        >
          <SettingSelect
            :model-value="draft.translationDisplayMode"
            :label="t('reader.fulltextTranslateDisplayMode', 'Display mode')"
            :options="displayModeOptions"
            @update:model-value="setDisplayMode"
          />
          <SettingSelect
            v-if="draft.translationDisplayMode === 'internal-comparison'"
            :model-value="draft.translationStyleLevel"
            :label="t('reader.fulltextTranslateStyle', 'Translation contrast')"
            :description="
              t(
                'reader.fulltextTranslateStyleHint',
                'Uses background and text color to tell translation apart from the original, without fading the type.',
              )
            "
            :options="styleLevelOptions"
            @update:model-value="setStyleLevel"
          />
        </SettingGroup>
      </div>
      <div class="flex gap-2 px-3 pb-3 pt-1">
        <Button
          v-if="isEnabled"
          class="h-11 flex-1 rounded-full text-base hover:bg-foreground/20"
          type="button"
          variant="secondary"
          :disabled="isClosing"
          @click="closeTranslate"
        >
          {{ t('reader.fulltextTranslateStop', 'Stop translation') }}
        </Button>
        <Button
          v-else
          class="h-11 flex-1 rounded-full text-base"
          type="button"
          :disabled="isConfirming"
          @click="confirm"
        >
          {{ t('reader.fulltextTranslateStart', 'Translate') }}
        </Button>
      </div>
    </template>
  </div>
</template>
