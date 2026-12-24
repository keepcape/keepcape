<script setup lang="ts">
import type { IFontLoader, Reader } from '@foxycape/core/kernal'
import { ChevronLeft } from '@lucide/vue'
import { computed, ref, watch, type Component } from 'vue'
import { useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import type { SettingsSubpage } from '@/components/reader-settings/settingsSubpage'
import SettingGroup from '@/components/reader-settings/SettingGroup.vue'
import SettingSwitch from '@/components/reader-settings/SettingSwitch.vue'

const props = defineProps<{
  reader: Reader | null
  isCompact: boolean
  showBottomBar: boolean
  formatPanel?: Component
  fontLoader?: IFontLoader
}>()

const emit = defineEmits<{
  'update:showBottomBar': [value: boolean]
  'update:nested': [value: boolean]
}>()

const { t } = useLocale()

const isFontPickerOpen = ref(false)
const activeSubpage = ref<SettingsSubpage | null>(null)

const subpageTitle = computed(() => {
  switch (activeSubpage.value) {
    case 'fonts':
      return t('reader.groupFonts', 'Fonts')
    case 'layout':
    case 'pdf-layout':
      return t('reader.groupLayout', 'Layout')
    case 'paragraph':
      return t('reader.groupParagraph', 'Line · Paragraph · Margin')
    case 'preview':
      return t('reader.groupPreview', 'Images')
    case 'theme':
    case 'pdf-theme':
      return t('reader.groupTheme', 'Theme')
    default:
      return ''
  }
})

const isRootPage = computed(() => !isFontPickerOpen.value && !activeSubpage.value)

watch(isRootPage, (root) => {
  emit('update:nested', !root)
}, { immediate: true })

watch(
  () => props.isCompact,
  (isCompact) => {
    if (!isCompact) {
      activeSubpage.value = null
    }
  },
)

watch(
  () => props.formatPanel,
  () => {
    activeSubpage.value = null
  },
)

const closeSubpage = () => {
  activeSubpage.value = null
}

useHistoryLayer(
  () => activeSubpage.value != null,
  closeSubpage,
)
</script>

<template>
  <div
    class="flex flex-col overflow-hidden"
    :class="isCompact
      ? 'w-auto max-w-none bg-card'
      : 'max-h-[min(70vh,32rem)] w-80 rounded-xl border bg-background shadow-md'"
    data-id="reader-settings-panel"
    @pointerdown.stop
  >
    <div
      v-if="isCompact && activeSubpage && !isFontPickerOpen"
      class="flex items-center gap-2 px-2 pb-1 pt-2"
    >
      <button
        class="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
        type="button"
        :aria-label="t('reader.back', 'Back')"
        @click="closeSubpage"
      >
        <ChevronLeft class="size-4 rtl:-scale-x-100" />
      </button>
      <div class="min-w-0 flex-1 truncate px-1 text-sm font-medium">
        {{ subpageTitle }}
      </div>
    </div>
    <div
      v-else-if="isRootPage && !isCompact"
      class="px-4 pb-2 pt-3 text-sm font-medium"
    >
      {{ t('reader.settings', 'Settings') }}
    </div>
    <div
      class="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pb-3 mb-2 mt-2"
      :class="THIN_SCROLLBAR_CLASS"
    >
      <component
        :is="formatPanel"
        v-if="formatPanel"
        v-model:active-subpage="activeSubpage"
        :reader="reader"
        :font-loader="fontLoader"
        :is-compact="isCompact"
        @update:picker-open="isFontPickerOpen = $event"
      />
      <SettingGroup
        v-if="isRootPage"
        :title="t('reader.groupInterface', 'Interface')"
      >
        <SettingSwitch
          :model-value="showBottomBar"
          :label="t('reader.showBottomBar', 'Bottom progress bar')"
          @update:model-value="emit('update:showBottomBar', $event)"
        />
      </SettingGroup>
    </div>
  </div>
</template>
