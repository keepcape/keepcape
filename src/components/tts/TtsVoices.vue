<script setup lang="ts">
import { Check, LoaderCircle } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { getHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import type { AiTranslatorContextDeps } from '@/services/translator'
import type { TtsVoice } from '@/services/tts/TtsSettings'
import { groupTtsVoices } from './groupTtsVoices'
import { getLocaleNameForTranslate, translateVoiceMeta } from './translateVoiceMeta'
import { formatVoiceTitle, getVoiceGender, isMultilingualVoice } from './voiceDisplay'

const props = defineProps<{
  translatorDeps: AiTranslatorContextDeps
  voices: TtsVoice[]
  currentVoiceName?: string
  pendingVoiceName?: string
}>()

const emit = defineEmits<{
  select: [voice: TtsVoice]
}>()

const { t, language } = useLocale()
const keyword = ref('')
const deviceLanguage = ref('')
const metaTranslateMap = ref(new Map<string, string>())
let translateToken = 0

onMounted(() => {
  deviceLanguage.value = getHostContext().device.getLanguage() || ''
})

onBeforeUnmount(() => {
  translateToken += 1
})

watch(
  () => [props.voices, language.value] as const,
  async ([voices, to]) => {
    const token = ++translateToken
    if (voices.length === 0 || !to) {
      metaTranslateMap.value = new Map()
      return
    }
    try {
      const nextMap = await translateVoiceMeta(props.translatorDeps, voices, to)
      if (token === translateToken) {
        metaTranslateMap.value = nextMap
      }
    } catch {
      if (token === translateToken) {
        metaTranslateMap.value = new Map()
      }
    }
  },
  { immediate: true },
)

const voiceTitle = (voice: TtsVoice) =>
  formatVoiceTitle(voice.displayName) || voice.displayName || voice.name

const voiceGender = (voice: TtsVoice) => getVoiceGender(voice.gender)

const resolveMetaText = (source?: string) => {
  if (!source) {
    return ''
  }
  return metaTranslateMap.value.get(source) ?? ''
}

const voiceMeta = (voice: TtsVoice) => {
  const gender = voiceGender(voice)
  const localeKey = getLocaleNameForTranslate(voice.localeName)
  const parts = [
    resolveMetaText(voice.gender)
      || (gender === 'male' ? t('reader.ttsMale', 'Male') : gender === 'female' ? t('reader.ttsFemale', 'Female') : ''),
    resolveMetaText(localeKey) || voice.localeName || '',
    isMultilingualVoice(voice) ? t('reader.ttsMultilingual', 'Multilingual') : '',
  ]
  return parts.filter(Boolean).join(' ')
}

const grouped = computed(() => {
  const ctx = getHostContext()
  const needle = keyword.value.trim().toLowerCase()
  const groups = groupTtsVoices({
    voices: props.voices,
    uiLanguage: language.value || ctx.locale.getCurrentLanguage(),
    deviceLanguage: deviceLanguage.value || ctx.device.getLanguage(),
    otherTitle: t('reader.ttsOtherVoices', 'Other'),
  })
  return groups
    .map((group) => ({
      title: group.title,
      items: needle
        ? group.items.filter((voice) => {
            const haystack = `${voiceTitle(voice)} ${voice.name} ${voice.lang} ${voice.localeName ?? ''} ${voice.gender ?? ''} ${voiceMeta(voice)}`.toLowerCase()
            return haystack.includes(needle)
          })
        : group.items,
    }))
    .filter((group) => group.items.length > 0)
})
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-2 py-1">
    <input
      v-model="keyword"
      type="search"
      class="h-8 w-full shrink-0 rounded-md border bg-background px-2 text-sm outline-none focus:ring-1 focus:ring-ring"
      :placeholder="t('reader.ttsSearchVoice', 'Search voices')"
    >
    <div
      class="min-h-0 flex-1 space-y-3 overflow-y-auto"
      :class="THIN_SCROLLBAR_CLASS"
    >
      <section
        v-for="group in grouped"
        :key="group.title"
      >
        <div class="px-1 pb-1 text-xs text-muted-foreground">
          {{ group.title }}
        </div>
        <div class="flex flex-col gap-1">
          <button
            v-for="voice in group.items"
            :key="voice.name"
            type="button"
            class="flex items-center gap-2 rounded-md px-2 py-1.5 text-start hover:bg-accent"
            :class="voice.name === currentVoiceName || voice.name === pendingVoiceName ? 'bg-secondary text-secondary-foreground' : ''"
            :disabled="!!pendingVoiceName"
            @click="emit('select', voice)"
          >
            <span
              v-if="voiceGender(voice) === 'male'"
              class="inline-flex size-4 shrink-0 text-[#4a90d9]"
              aria-hidden="true"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M15 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M15 8h3l2 4-2 1v5h-3v-5l-2-1 2-4h3" />
              </svg>
            </span>
            <span
              v-else-if="voiceGender(voice) === 'female'"
              class="inline-flex size-4 shrink-0 text-[#e88ba6]"
              aria-hidden="true"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm0 9a6 6 0 0 1 6 6v2H6v-2a6 6 0 0 1 6-6Z" />
              </svg>
            </span>
            <span
              v-else
              class="size-4 shrink-0"
            />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm">{{ voiceTitle(voice) }}</span>
              <span
                v-if="voiceMeta(voice)"
                class="mt-0.5 block truncate text-xs text-muted-foreground"
              >
                {{ voiceMeta(voice) }}
              </span>
            </span>
            <LoaderCircle
              v-if="voice.name === pendingVoiceName"
              class="size-4 shrink-0 animate-spin text-primary"
            />
            <Check
              v-else-if="voice.name === currentVoiceName"
              class="size-4 shrink-0 text-primary"
            />
          </button>
        </div>
      </section>
      <div
        v-if="grouped.length === 0"
        class="px-2 py-6 text-center text-sm text-muted-foreground"
      >
        {{ t('reader.ttsNoVoices', 'No voices available') }}
      </div>
    </div>
  </div>
</template>
