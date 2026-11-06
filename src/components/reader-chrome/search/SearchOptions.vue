<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { SlidersHorizontal } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import SettingSwitch from '@/components/reader-chrome/settings/SettingSwitch.vue'
import {
  findReaderRoot,
  getSafeViewportRect,
  popFromTriggerClass,
  useDismissOnOutside,
  useHistoryLayer,
  useReaderDismissMask,
} from '@/composables'
import type { SearchMatchOptions } from '@/services/search'
import { resolveElementTextDirection } from '../textDirection'

const props = defineProps<{
  open: boolean
  options: SearchMatchOptions
  t: (key: string, fallback: string) => string
  showTranslationOption?: boolean
  searchInTranslation?: boolean
  translationOptionDisabled?: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  change: [patch: Partial<SearchMatchOptions>]
  'update:searchInTranslation': [value: boolean]
}>()

const triggerEl = ref<HTMLElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const rootEl = computed(() => findReaderRoot(triggerEl.value))
const triggerDir = computed(() => resolveElementTextDirection(triggerEl.value))
const panelStyle = ref<Record<string, string>>({})
const panelAbove = ref(false)

const setOption = (key: keyof SearchMatchOptions, value: boolean) => {
  emit('change', { [key]: value })
}

const toggleOpen = () => {
  emit('update:open', !props.open)
}

const positionPanel = () => {
  const trigger = triggerEl.value
  if (!trigger) {
    return
  }
  const rect = trigger.getBoundingClientRect()
  const gap = 6
  const width = props.showTranslationOption ? 240 : 200
  const safe = getSafeViewportRect(8)
  let left = rect.right - width
  left = Math.max(safe.left, Math.min(left, safe.right - width))
  let top = rect.bottom + gap
  panelAbove.value = false
  panelStyle.value = {
    position: 'fixed',
    top: `${top}px`,
    left: `${left}px`,
    minWidth: `${width}px`,
    zIndex: '50',
    transformOrigin: 'top right',
  }
  void nextTick(() => {
    const panel = panelRef.value
    if (!panel) {
      return
    }
    const panelRect = panel.getBoundingClientRect()
    if (panelRect.bottom > safe.bottom) {
      top = Math.max(safe.top, rect.top - panelRect.height - gap)
      panelAbove.value = true
      panelStyle.value = {
        ...panelStyle.value,
        top: `${top}px`,
        transformOrigin: 'bottom right',
      }
    }
  })
}

useHistoryLayer(
  () => props.open,
  () => emit('update:open', false),
)

const closePanel = () => {
  emit('update:open', false)
}

useReaderDismissMask(() => props.open, closePanel)

useDismissOnOutside({
  isOpen: () => props.open,
  getRoots: () => [triggerEl.value, panelRef.value],
  onDismiss: closePanel,
})

watch(
  () => props.open,
  (value) => {
    if (value) {
      void nextTick().then(positionPanel)
    }
  },
)

onMounted(() => {
  window.addEventListener('resize', positionPanel)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', positionPanel)
})
</script>

<template>
  <div ref="triggerEl">
    <Button
      size="icon-sm"
      variant="ghost"
      type="button"
      :class="open ? 'bg-primary/20 text-primary hover:bg-primary/30' : ''"
      :title="t('reader.searchOptions', 'Search options')"
      :aria-expanded="open"
      aria-haspopup="dialog"
      @click.stop="toggleOpen"
    >
      <SlidersHorizontal />
    </Button>
  </div>
  <Teleport
    v-if="rootEl"
    :to="rootEl"
  >
    <Transition name="pop-scale">
    <div
      v-if="open"
      ref="panelRef"
      :class="popFromTriggerClass(panelAbove)"
      class="flex flex-col rounded-md border bg-popover p-2 text-sm text-foreground shadow-md"
      data-reader-overlay
      :dir="triggerDir"
      role="dialog"
      :aria-label="t('reader.searchOptions', 'Search options')"
      :style="panelStyle"
      @mousedown.stop
      @click.stop
    >
      <SettingSwitch
        :model-value="options.caseSensitive"
        :label="t('reader.searchCaseSensitive', 'Match case')"
        @update:model-value="setOption('caseSensitive', $event)"
      />
      <SettingSwitch
        :model-value="options.matchDiacritics"
        :label="t('reader.searchDiacritics', 'Match diacritics')"
        @update:model-value="setOption('matchDiacritics', $event)"
      />
      <SettingSwitch
        :model-value="options.entireWord"
        :label="t('reader.searchEntireWord', 'Whole words')"
        @update:model-value="setOption('entireWord', $event)"
      />
      <SettingSwitch
        v-if="showTranslationOption"
        :model-value="!!searchInTranslation"
        :disabled="translationOptionDisabled"
        :label="t('reader.searchInTranslation', 'Search in translation')"
        :description="translationOptionDisabled ? t('reader.searchInTranslationHint', 'Available only in side-by-side translation.') : undefined"
        @update:model-value="emit('update:searchInTranslation', $event)"
      />
    </div>
    </Transition>
  </Teleport>
</template>
