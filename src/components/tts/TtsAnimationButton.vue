<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import BusyRing from '@/components/ui/BusyRing.vue'
import { useDismissOnOutside, useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import type { TranslationDisplayMode } from '@/storage/models/fulltextTranslation'
import type { ITextToSpeech } from '@/services/tts/ITextToSpeech'
import { TtsEventNames } from '@/services/tts/TtsEventNames'
import TtsToolbar from './TtsToolbar.vue'

const AUTO_OPEN_MS = 800

const props = defineProps<{
  tts: ITextToSpeech
  placement?: 'top' | 'bottom' | 'start'
  size?: 'icon' | 'icon-sm'
  canFulltext?: boolean
  fulltextEnabled?: boolean
  fulltextDisplayMode?: TranslationDisplayMode
  ttsInTranslation?: boolean
}>()

const emit = defineEmits<{
  settings: []
  close: []
  'update:ttsInTranslation': [value: boolean]
}>()

const { t } = useLocale()
const speaking = ref(props.tts.speaking && !props.tts.paused)
const loading = ref(props.tts.loading)
const navOpen = ref(false)
const rootEl = ref<HTMLElement | null>(null)
let autoOpenTimer = 0
let hasAutoOpened = false

const toolbarPlacementClass = computed(() => {
  if (props.placement === 'start') {
    return 'end-full top-1/2 me-1'
  }
  if (props.placement === 'top') {
    return 'pop-origin-bottom-end bottom-full end-0 mb-1'
  }
  return 'pop-origin-top-end end-0 top-full mt-1'
})

const toolbarStyle = computed(() =>
  props.placement === 'start'
    ? { translate: '0 -50%', transformOrigin: 'right center' }
    : undefined,
)

const refreshState = () => {
  speaking.value = props.tts.speaking && !props.tts.paused
  loading.value = props.tts.loading
}

const closeNav = () => {
  navOpen.value = false
}

const openNav = () => {
  navOpen.value = true
}

const toggleNav = () => {
  if (navOpen.value) {
    closeNav()
    return
  }
  openNav()
}

const onTriggerClick = () => {
  toggleNav()
}

const onSettings = () => {
  closeNav()
  emit('settings')
}

const onClose = () => {
  closeNav()
  emit('close')
}

useHistoryLayer(navOpen, closeNav)

useDismissOnOutside({
  isOpen: navOpen,
  getRoots: () => [rootEl.value],
  onDismiss: closeNav,
})

watch(loading, (isLoading) => {
  window.clearTimeout(autoOpenTimer)
  if (!isLoading || hasAutoOpened) {
    return
  }
  autoOpenTimer = window.setTimeout(() => {
    if (loading.value) {
      hasAutoOpened = true
      navOpen.value = true
    }
  }, AUTO_OPEN_MS)
}, { immediate: true })

onMounted(() => {
  refreshState()
  props.tts.events.on(TtsEventNames.SpeechStart, refreshState)
  props.tts.events.on(TtsEventNames.SpeechPause, refreshState)
  props.tts.events.on(TtsEventNames.SpeechEnd, refreshState)
  props.tts.events.on(TtsEventNames.SpeechCanceled, refreshState)
  props.tts.events.on(TtsEventNames.SpeechLoading, refreshState)
})

onBeforeUnmount(() => {
  window.clearTimeout(autoOpenTimer)
  props.tts.events.off(TtsEventNames.SpeechStart, refreshState)
  props.tts.events.off(TtsEventNames.SpeechPause, refreshState)
  props.tts.events.off(TtsEventNames.SpeechEnd, refreshState)
  props.tts.events.off(TtsEventNames.SpeechCanceled, refreshState)
  props.tts.events.off(TtsEventNames.SpeechLoading, refreshState)
})
</script>

<template>
  <div
    ref="rootEl"
    class="relative"
  >
    <Button
      :size="size ?? 'icon-sm'"
      variant="ghost"
      type="button"
      data-id="tts-animation-button"
      :title="t('reader.ttsMenu', 'Read-aloud menu')"
      class="relative"
      :class="speaking ? 'text-primary hover:text-primary' : ''"
      @click="onTriggerClick"
    >
      <BusyRing :active="loading" />
      <svg
        class="sound-bars-icon size-4"
        aria-hidden="true"
        width="20"
        height="20"
        viewBox="0 0 20 20"
      >
        <g :class="{ 'sound-bars--playing': speaking }">
          <rect
            class="bar bar-1"
            x="3"
            y="8"
            width="2.5"
            height="4"
            rx="1"
          />
          <rect
            class="bar bar-2"
            x="7"
            y="6"
            width="2.5"
            height="8"
            rx="1"
          />
          <rect
            class="bar bar-3"
            x="11"
            y="4"
            width="2.5"
            height="12"
            rx="1"
          />
          <rect
            class="bar bar-4"
            x="15"
            y="7"
            width="2.5"
            height="6"
            rx="1"
          />
        </g>
      </svg>
    </Button>
    <Transition name="pop-scale">
    <div
      v-if="navOpen"
      class="pop-scale absolute z-40"
      :class="toolbarPlacementClass"
      :style="toolbarStyle"
    >
      <TtsToolbar
        :tts="tts"
        :can-fulltext="canFulltext"
        :fulltext-enabled="fulltextEnabled"
        :fulltext-display-mode="fulltextDisplayMode"
        :tts-in-translation="ttsInTranslation"
        :menu-placement="placement === 'top' ? 'top' : 'bottom'"
        @settings="onSettings"
        @close="onClose"
        @update:tts-in-translation="emit('update:ttsInTranslation', $event)"
      />
    </div>
    </Transition>
  </div>
</template>

<style scoped>
.sound-bars-icon {
  fill: currentColor;
  overflow: visible;
}

.sound-bars-icon .bar {
  transform-origin: center 100%;
  transition: transform 0.15s ease;
}

.sound-bars-icon .sound-bars--playing .bar-1 {
  animation: bar-pulse 1s ease-in-out infinite;
}

.sound-bars-icon .sound-bars--playing .bar-2 {
  animation: bar-pulse 1s ease-in-out 0.2s infinite;
}

.sound-bars-icon .sound-bars--playing .bar-3 {
  animation: bar-pulse 1s ease-in-out 0.3s infinite;
}

.sound-bars-icon .sound-bars--playing .bar-4 {
  animation: bar-pulse 1s ease-in-out 0.5s infinite;
}

@keyframes bar-pulse {
  0%,
  100% {
    transform: scaleY(0.6);
  }

  50% {
    transform: scaleY(1.2);
  }
}
</style>
