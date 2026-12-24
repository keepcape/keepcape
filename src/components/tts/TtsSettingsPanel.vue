<script setup lang="ts">
import { ChevronLeft, ChevronRight, LoaderCircle } from '@lucide/vue'
import { computed, onMounted, ref } from 'vue'
import { Button } from '@/components/ui/button'
import { useHistoryLayer } from '@/composables'
import { getHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import SettingGroup from '@/components/reader-settings/SettingGroup.vue'
import { SettingHint, SettingLabel, SettingValue } from '@/components/ui/setting-text'
import SettingSlider from '@/components/reader-settings/SettingSlider.vue'
import SettingSwitch from '@/components/reader-settings/SettingSwitch.vue'
import {
  canChooseFulltextTranslationText,
  resolveFulltextTextSource,
} from '@/fulltext-api/compat'
import type { TranslationDisplayMode } from '@/storage/models/fulltextTranslation'
import type { AiTranslatorContextDeps } from '@/services/translator'
import type { ITextToSpeech } from '@/services/tts/ITextToSpeech'
import type { TtsVoice } from '@/services/tts/TtsSettings'
import { groupTtsVoices } from './groupTtsVoices'
import TtsVoices from './TtsVoices.vue'
import { formatVoiceTitle } from './voiceDisplay'

const props = defineProps<{
  translatorDeps: AiTranslatorContextDeps
  tts: ITextToSpeech
  isCompact?: boolean
  canFulltext?: boolean
  fulltextEnabled?: boolean
  fulltextDisplayMode?: TranslationDisplayMode
  ttsInTranslation?: boolean
}>()

const emit = defineEmits<{
  'update:ttsInTranslation': [value: boolean]
  close: []
}>()

const { t, language } = useLocale()
const voices = ref<TtsVoice[]>([])
const showVoices = ref(false)

useHistoryLayer(showVoices, () => {
  showVoices.value = false
})
const isVoicesLoading = ref(true)
const pendingVoiceName = ref('')
const rate = ref(props.tts.settings.rate ?? 1)
const volume = ref(props.tts.settings.volume ?? 1)
const autoSync = ref(props.tts.settings.autoSyncLocation !== false)
const highlightWord = ref(props.tts.settings.highlightWord !== false)
const showTranslationSwitch = computed(() => !!props.canFulltext && !!props.fulltextEnabled)
const canChooseTranslationText = computed(() =>
  canChooseFulltextTranslationText(
    props.fulltextEnabled === true,
    props.fulltextDisplayMode ?? 'internal-comparison',
  ),
)
const effectiveTtsInTranslation = computed(
  () =>
    resolveFulltextTextSource(
      props.fulltextEnabled === true,
      props.fulltextDisplayMode ?? 'internal-comparison',
      props.ttsInTranslation === true,
    ) === 'translation',
)
const selectedVoiceName = ref(props.tts.voiceSettings?.voiceName ?? '')
const currentVoiceName = computed(() => selectedVoiceName.value)
const currentVoiceLabel = computed(() => {
  const current = voices.value.find((item) => item.name === currentVoiceName.value)
  return formatVoiceTitle(current?.displayName) || current?.displayName || current?.name || t('reader.ttsSelectVoice', 'Choose a voice')
})
const availableVoiceCount = computed(() => {
  if (voices.value.length === 0) {
    return 0
  }
  const ctx = getHostContext()
  const groups = groupTtsVoices({
    voices: voices.value,
    uiLanguage: language.value || ctx.locale.getCurrentLanguage(),
    deviceLanguage: ctx.device.getLanguage(),
    otherTitle: t('reader.ttsOtherVoices', 'Other'),
  })
  return groups.reduce((total, group) => total + group.items.length, 0)
})
const voiceCountLabel = computed(() =>
  t('reader.ttsVoiceCount', '{count} available', { count: availableVoiceCount.value }),
)

onMounted(async () => {
  isVoicesLoading.value = true
  try {
    voices.value = await props.tts.getVoices()
  } finally {
    isVoicesLoading.value = false
  }
})

const onRateChange = async (value: number) => {
  rate.value = value
  await props.tts.setRate(value)
}

const onVolumeChange = async (value: number) => {
  volume.value = value
  await props.tts.setVolume(value)
}

const onAutoSyncChange = async (value: boolean) => {
  autoSync.value = value
  await props.tts.toggleAutoSyncLocation(value)
}

const onHighlightWordChange = async (value: boolean) => {
  highlightWord.value = value
  await props.tts.toggleHighlightWord(value)
}

const onSelectVoice = async (voice: TtsVoice) => {
  if (pendingVoiceName.value || voice.name === currentVoiceName.value) {
    return
  }
  const previousVoiceName = selectedVoiceName.value
  selectedVoiceName.value = voice.name
  pendingVoiceName.value = voice.name
  try {
    await props.tts.setVoice(voice.name, voice.lang)
    showVoices.value = false
  } catch (error) {
    selectedVoiceName.value = previousVoiceName
    throw error
  } finally {
    pendingVoiceName.value = ''
  }
}

const openVoices = () => {
  if (isVoicesLoading.value) {
    return
  }
  showVoices.value = true
}

const onCloseTts = async () => {
  await props.tts.cancel()
  emit('close')
}
</script>

<template>
  <div
    class="flex flex-col overflow-hidden"
    :class="isCompact
      ? 'min-h-0 w-auto max-w-none flex-1 bg-card'
      : 'max-h-[min(70vh,32rem)] w-80 rounded-xl border bg-background shadow-md'"
    data-id="tts-settings-panel"
    @pointerdown.stop
  >
    <div class="flex items-center gap-1 px-2 pb-2 pt-2 min-h-10">
      <button
        v-if="showVoices"
        class="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
        type="button"
        :aria-label="t('reader.back', 'Back')"
        @click="showVoices = false"
      >
        <ChevronLeft class="size-4 rtl:-scale-x-100" />
      </button>
      <div class="min-w-0 flex-1 truncate px-2 text-sm font-medium">
        {{ showVoices ? t('reader.ttsVoice', 'Voice') : t('reader.ttsSettings', 'Read-aloud settings') }}
      </div>
    </div>
    <div
      class="mt-0 min-h-0 flex-1 overflow-y-auto px-3 flex flex-col gap-4 py-1"
      :class="[THIN_SCROLLBAR_CLASS, showVoices ? '!py-1' : '']"
    >
      <TtsVoices
        v-if="showVoices"
        :translator-deps="translatorDeps"
        :voices="voices"
        :current-voice-name="currentVoiceName"
        :pending-voice-name="pendingVoiceName"
        @select="onSelectVoice"
      />
      <template v-else>
        <SettingGroup v-if="showTranslationSwitch">
          <SettingSwitch
            :model-value="effectiveTtsInTranslation"
            :disabled="!canChooseTranslationText"
            :label="t('reader.ttsInTranslation', 'Listen to translation')"
            :description="canChooseTranslationText
              ? t('reader.ttsInTranslationHint', 'When on, prefer the translated text.')
              : t('reader.ttsInTranslationDisabledHint', 'Available only in side-by-side translation. In translation-only mode, the translation is read automatically.')"
            @update:model-value="emit('update:ttsInTranslation', $event)"
          />
        </SettingGroup>
        <SettingGroup>
          <SettingSlider
            :model-value="rate"
            :label="t('reader.ttsRate', 'Speed')"
            :min="0.5"
            :max="2"
            :step="0.1"
            :default-value="1"
            @update:model-value="onRateChange"
          />
          <SettingSlider
            :model-value="volume"
            :label="t('reader.ttsVolume', 'Volume')"
            :min="0"
            :max="1"
            :step="0.05"
            :default-value="1"
            @update:model-value="onVolumeChange"
          />
        </SettingGroup>
        <SettingGroup>
          <button
            type="button"
            class="flex w-full items-center justify-between gap-3 px-3 py-3 text-start hover:bg-accent"
            :disabled="isVoicesLoading"
            @click="openVoices"
          >
            <span class="min-w-0">
              <SettingLabel class="block">{{ t('reader.ttsVoice', 'Voice') }}</SettingLabel>
              <SettingHint
                v-if="!isVoicesLoading && availableVoiceCount > 0"
                class="mt-0.5 block"
              >{{ voiceCountLabel }}</SettingHint>
            </span>
            <span class="inline-flex min-w-0 items-center gap-1 text-muted-foreground/80">
              <LoaderCircle
                v-if="isVoicesLoading"
                class="size-3.5 shrink-0 animate-spin"
              />
              <template v-else>
                <SettingValue class="truncate">{{ currentVoiceLabel }}</SettingValue>
                <ChevronRight class="size-3.5 shrink-0 opacity-70 rtl:-scale-x-100" />
              </template>
            </span>
          </button>
        </SettingGroup>
        <SettingGroup>
          <SettingSwitch
            :model-value="highlightWord"
            :label="t('reader.ttsHighlightWord', 'Word highlight')"
            :description="t('reader.ttsHighlightWordHint', 'When on, highlight the word being spoken.')"
            @update:model-value="onHighlightWordChange"
          />
          <SettingSwitch
            :model-value="autoSync"
            :label="t('reader.ttsAutoSync', 'Follow along')"
            :description="t('reader.ttsAutoSyncHint', 'When on, the page scrolls to keep up with the current reading position.')"
            @update:model-value="onAutoSyncChange"
          />
        </SettingGroup>
      </template>
    </div>
    <div
      v-if="!showVoices"
      class="flex gap-2 px-3 py-3"
    >
      <Button
        class="h-11 flex-1 rounded-full text-base hover:bg-foreground/20"
        type="button"
        variant="secondary"
        @click="onCloseTts"
      >
        {{ t('reader.ttsStop', 'Stop reading') }}
      </Button>
    </div>
  </div>
</template>
