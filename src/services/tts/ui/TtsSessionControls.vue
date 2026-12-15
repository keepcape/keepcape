<script setup lang="ts">
import { LoaderCircle, MapPin, Pause, Play, Settings, X } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import type { ITextToSpeech } from '../ITextToSpeech'
import { TtsEventNames } from '../TtsEventNames'

const props = defineProps<{
  tts?: ITextToSpeech | null
  loading?: boolean
  layout?: 'horizontal' | 'vertical'
  plain?: boolean
  strokeWidth?: number
  showSpaceHint?: boolean
}>()

const emit = defineEmits<{
  settings: []
  cancel: []
}>()

const { t } = useLocale()
const controlButtonSize = computed(() => (props.plain ? 'icon-sm' : 'icon') as 'icon-sm' | 'icon')
const controlButtonClass = computed(() => (props.plain ? 'hover:text-foreground rounded-full' : 'rounded-full'))
const speaking = ref(false)
const sessionLoading = ref(false)

const refreshState = () => {
  const tts = props.tts
  speaking.value = !!tts?.speaking && !tts.paused
  sessionLoading.value = !!tts?.loading
}

const isLoading = () => props.loading === true || sessionLoading.value

const primaryTitle = computed(() => {
  if (isLoading()) {
    return t('reader.ttsStop', 'Stop reading')
  }
  if (props.showSpaceHint) {
    return t('reader.ttsSpaceHint', 'Space toggles playback')
  }
  return speaking.value
    ? t('reader.ttsPause', 'Pause')
    : t('reader.ttsPlay', 'Play')
})

const onPrimary = async () => {
  if (isLoading()) {
    emit('cancel')
    return
  }
  const tts = props.tts
  if (!tts) {
    emit('cancel')
    return
  }
  if (tts.speaking && !tts.paused) {
    await tts.pause()
    return
  }
  if (tts.paused) {
    await tts.resume()
    return
  }
  await tts.play()
}

const bindTts = (tts: ITextToSpeech | null | undefined) => {
  tts?.events.on(TtsEventNames.SpeechStart, refreshState)
  tts?.events.on(TtsEventNames.SpeechPause, refreshState)
  tts?.events.on(TtsEventNames.SpeechEnd, refreshState)
  tts?.events.on(TtsEventNames.SpeechCanceled, refreshState)
  tts?.events.on(TtsEventNames.SpeechLoading, refreshState)
}

const unbindTts = (tts: ITextToSpeech | null | undefined) => {
  tts?.events.off(TtsEventNames.SpeechStart, refreshState)
  tts?.events.off(TtsEventNames.SpeechPause, refreshState)
  tts?.events.off(TtsEventNames.SpeechEnd, refreshState)
  tts?.events.off(TtsEventNames.SpeechCanceled, refreshState)
  tts?.events.off(TtsEventNames.SpeechLoading, refreshState)
}

watch(
  () => props.tts,
  (tts, previous) => {
    unbindTts(previous)
    bindTts(tts)
    refreshState()
  },
)

onMounted(() => {
  bindTts(props.tts)
  refreshState()
})

onBeforeUnmount(() => {
  unbindTts(props.tts)
})
</script>

<template>
  <div
    class="pointer-events-auto flex px-1"
    :class="plain
      ? 'items-center gap-1'
      : ['gap-1 rounded-full bg-background py-3', layout === 'vertical' ? 'reader-float-rail flex-col items-center border w-[var(--chrome-rail-float)]' : 'flex-row border shadow-md']"
    data-id="tts-session-controls"
  >
    <Button
      :size="controlButtonSize"
      variant="ghost"
      type="button"
      :class="controlButtonClass"
      data-id="tts-toggle"
      :title="primaryTitle"
      @click="onPrimary"
    >
      <span
        v-if="isLoading()"
        class="inline-flex size-4 shrink-0 [transform:translateZ(0)]"
      >
        <span class="inline-flex size-full animate-spin">
          <LoaderCircle :stroke-width="strokeWidth ?? 2" class="size-4" />
        </span>
      </span>
      <Pause
        v-else-if="speaking"
        :stroke-width="strokeWidth ?? 2" class="size-4"
      />
      <Play
        v-else
        :stroke-width="strokeWidth ?? 2" class="size-4"
      />
    </Button>
    <Button
      :size="controlButtonSize"
      variant="ghost"
      type="button"
      :class="controlButtonClass"
      data-id="tts-session-settings"
      :title="t('reader.ttsSettings', 'Read-aloud settings')"
      @click="emit('settings')"
    >
      <Settings :stroke-width="strokeWidth ?? 2" class="size-4" />
    </Button>
    <Button
      :size="controlButtonSize"
      variant="ghost"
      type="button"
      :class="controlButtonClass"
      data-id="tts-goto-location"
      :title="t('reader.ttsGotoLocation', 'Go to current reading position')"
      @click="props.tts?.gotoCurrentLocation()"
    >
      <MapPin :stroke-width="strokeWidth ?? 2" class="size-4" />
    </Button>
    <Button
      :size="controlButtonSize"
      variant="ghost"
      type="button"
      :class="controlButtonClass"
      data-id="tts-session-close"
      :title="t('reader.ttsStop', 'Stop reading')"
      @click="emit('cancel')"
    >
      <X :stroke-width="strokeWidth ?? 2" class="size-4" />
    </Button>
  </div>
</template>

<style scoped>
.reader-float-rail {
  box-shadow: 0 0 14px color-mix(in srgb, var(--foreground) 18%, transparent);
}
</style>
