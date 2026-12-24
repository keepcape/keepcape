<script setup lang="ts">
import { LoaderCircle, MapPin , Pause, Play, Settings, Square } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import { canChooseFulltextTranslationText } from '@/fulltext-api/compat'
import type { TranslationDisplayMode } from '@/storage/models/fulltextTranslation'
import type { ITextToSpeech } from '@/services/tts/ITextToSpeech'
import { TtsEventNames } from '@/services/tts/TtsEventNames'
import TtsSourceSegment from './TtsSourceSegment.vue'

const props = defineProps<{
  tts: ITextToSpeech
  canFulltext?: boolean
  fulltextEnabled?: boolean
  fulltextDisplayMode?: TranslationDisplayMode
  ttsInTranslation?: boolean
  menuPlacement?: 'top' | 'bottom'
}>()

const emit = defineEmits<{
  settings: []
  close: []
  'update:ttsInTranslation': [value: boolean]
}>()

const showSourceSegment = computed(() =>
  !!props.canFulltext &&
  canChooseFulltextTranslationText(
    props.fulltextEnabled === true,
    props.fulltextDisplayMode ?? 'internal-comparison',
  ),
)

const { t } = useLocale()
const speaking = ref(false)
const loading = ref(false)

const refreshState = () => {
  speaking.value = props.tts.speaking && !props.tts.paused
  loading.value = props.tts.loading
}

const togglePlay = async () => {
  if (!props.tts.paused && !props.tts.speaking) {
    await props.tts.play()
    return
  }
  if (props.tts.paused) {
    await props.tts.resume()
    return
  }
  await props.tts.pause()
}

const closeTts = async () => {
  await props.tts.cancel()
  emit('close')
}

onMounted(() => {
  refreshState()
  props.tts.events.on(TtsEventNames.SpeechStart, refreshState)
  props.tts.events.on(TtsEventNames.SpeechPause, refreshState)
  props.tts.events.on(TtsEventNames.SpeechEnd, refreshState)
  props.tts.events.on(TtsEventNames.SpeechCanceled, refreshState)
  props.tts.events.on(TtsEventNames.SpeechLoading, refreshState)
})

onBeforeUnmount(() => {
  props.tts.events.off(TtsEventNames.SpeechStart, refreshState)
  props.tts.events.off(TtsEventNames.SpeechPause, refreshState)
  props.tts.events.off(TtsEventNames.SpeechEnd, refreshState)
  props.tts.events.off(TtsEventNames.SpeechCanceled, refreshState)
  props.tts.events.off(TtsEventNames.SpeechLoading, refreshState)
})
</script>

<template>
  <div
    class="flex items-center gap-1 rounded-full border bg-popover px-2 py-1 shadow-md"
    data-id="tts-toolbar"
  >
    <Button
      size="icon-sm"
      variant="ghost"
      type="button"
      class="text-muted-foreground hover:text-foreground"
      :title="t('reader.ttsGotoLocation', 'Go to current reading position')"
      @click="() => props.tts.gotoCurrentLocation()"
    >
      <MapPin  class="size-4" />
    </Button>
    <Button
      size="icon-sm"
      variant="ghost"
      type="button"
      class="text-muted-foreground hover:text-foreground"
      :disabled="loading"
      :title="speaking ? t('reader.ttsPause', 'Pause') : t('reader.ttsPlay', 'Play')"
      @click="togglePlay"
    >
      <LoaderCircle
        v-if="loading"
        class="size-4 animate-spin"
      />
      <Pause
        v-else-if="speaking"
        class="size-4"
      />
      <Play
        v-else
        class="size-4"
      />
    </Button>
    <Button
      size="icon-sm"
      variant="ghost"
      type="button"
      class="text-muted-foreground hover:text-foreground"
      :title="t('reader.ttsStop', 'Stop reading')"
      @click="closeTts"
    >
      <Square class="size-4" />
    </Button>
    <Button
      size="icon-sm"
      variant="ghost"
      type="button"
      class="text-muted-foreground hover:text-foreground"
      :title="t('reader.ttsSettings', 'Read-aloud settings')"
      @click="emit('settings')"
    >
      <Settings class="size-4" />
    </Button>
    <TtsSourceSegment
      v-if="showSourceSegment"
      class="ms-0.5"
      :fulltext-enabled="!!fulltextEnabled"
      :fulltext-display-mode="fulltextDisplayMode"
      :tts-in-translation="ttsInTranslation"
      :menu-placement="menuPlacement"
      @update:tts-in-translation="emit('update:ttsInTranslation', $event)"
    />
  </div>
</template>
