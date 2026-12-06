<script setup lang="ts">
import { ChevronDown } from '@lucide/vue'
import { computed, ref } from 'vue'
import { useDismissOnOutside, useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import {
  canChooseFulltextTranslationText,
  resolveFulltextTextSource,
} from '@/fulltext-translate/compat/types'
import type { TranslationDisplayMode } from '@/fulltext-translate/types'

const props = defineProps<{
  fulltextEnabled: boolean
  fulltextDisplayMode?: TranslationDisplayMode
  ttsInTranslation?: boolean
  menuPlacement?: 'top' | 'bottom'
}>()

const emit = defineEmits<{
  'update:ttsInTranslation': [value: boolean]
}>()

const { t } = useLocale()
const open = ref(false)
const rootEl = ref<HTMLElement | null>(null)

const canChoose = computed(() =>
  canChooseFulltextTranslationText(
    props.fulltextEnabled,
    props.fulltextDisplayMode ?? 'internal-comparison',
  ),
)

const isTranslation = computed(
  () =>
    resolveFulltextTextSource(
      props.fulltextEnabled,
      props.fulltextDisplayMode ?? 'internal-comparison',
      props.ttsInTranslation === true,
    ) === 'translation',
)

const currentLabel = computed(() =>
  isTranslation.value
    ? t('reader.ttsSourceTranslation', 'Translation')
    : t('reader.ttsSourceOriginal', 'Original'),
)

const menuClass = computed(() =>
  props.menuPlacement === 'top'
    ? 'pop-origin-bottom-end bottom-full end-0 mb-1'
    : 'pop-origin-top-end top-full end-0 mt-1',
)

const select = (translation: boolean) => {
  open.value = false
  if (!canChoose.value || isTranslation.value === translation) {
    return
  }
  emit('update:ttsInTranslation', translation)
}

useHistoryLayer(open, () => {
  open.value = false
})

useDismissOnOutside({
  isOpen: open,
  getRoots: () => [rootEl.value],
  onDismiss: () => {
    open.value = false
  },
})
</script>

<template>
  <div
    ref="rootEl"
    class="relative"
    data-id="tts-source-segment"
  >
    <button
      type="button"
      class="inline-flex h-8 items-center gap-0.5 rounded-full px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
      :aria-expanded="open"
      :aria-haspopup="true"
      :aria-label="t('reader.ttsSource', 'What to read')"
      :title="currentLabel"
      data-id="tts-source-trigger"
      @click="open = !open"
    >
      <span>{{ currentLabel }}</span>
      <ChevronDown
        class="size-3 opacity-70 transition-transform"
        :class="open ? 'rotate-180' : ''"
      />
    </button>
    <Transition name="pop-scale">
    <div
      v-if="open"
      class="pop-scale absolute z-50 min-w-max overflow-hidden rounded-md border bg-popover flex flex-col gap-1 py-3 px-2 text-sm shadow-md"
      :class="menuClass"
      role="listbox"
    >
      <button
        type="button"
        class="flex w-full whitespace-nowrap px-2.5 py-1.5 text-start hover:bg-accent rounded-md"
        :class="!isTranslation ? 'text-primary' : 'text-foreground'"
        role="option"
        :aria-selected="!isTranslation"
        data-id="tts-source-original"
        @click="select(false)"
      >
        {{ t('reader.ttsListenOriginal', 'Listen to original') }}
      </button>
      <button
        type="button"
        class="flex w-full whitespace-nowrap px-2.5 py-1.5 text-start hover:bg-accent rounded-md"
        :class="isTranslation ? 'text-primary' : 'text-foreground'"
        role="option"
        :aria-selected="isTranslation"
        data-id="tts-source-translation"
        @click="select(true)"
      >
        {{ t('reader.ttsListenTranslation', 'Listen to translation') }}
      </button>
    </div>
    </Transition>
  </div>
</template>
