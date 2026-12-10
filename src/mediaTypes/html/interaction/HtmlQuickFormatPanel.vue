<script setup lang="ts">
import type { Reader } from '@foxycape/core/kernal'
import { getHostContext } from '@/hostContext'
import { ref } from 'vue'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import FontSizeControl from '@/components/reader-chrome/settings/FontSizeControl.vue'
import LineHeightControl from '@/components/reader-chrome/settings/LineHeightControl.vue'
import PageMarginControl from '@/components/reader-chrome/settings/PageMarginControl.vue'
import SettingGroup from '@/components/reader-chrome/settings/SettingGroup.vue'
import SettingNavRow from '@/components/reader-chrome/settings/SettingNavRow.vue'
import SettingSlider from '@/components/reader-chrome/settings/SettingSlider.vue'
import SettingThemePicker from '@/components/reader-chrome/settings/SettingThemePicker.vue'
import HtmlFontSettings from './HtmlFontSettings.vue'
import { useHtmlTypographySettings } from './useHtmlTypographySettings'

const props = defineProps<{
  reader: Reader | null
}>()

const emit = defineEmits<{
  'open-all-settings': []
}>()

const { t } = useLocale()
const fontPickerOpen = ref(false)

const {
  fontSize,
  lineHeight,
  paragraphHeight,
  pageMargin,
  defaultFontSize,
  defaultLineHeight,
  defaultParagraphHeight,
  defaultPageMargin,
  resetToDefaultLabel,
  onFontSize,
  onLineHeight,
  onParagraphHeight,
  onPageMargin,
} = useHtmlTypographySettings(() => props.reader, getHostContext().fontLoader)
</script>

<template>
  <div
    class="flex w-auto max-w-none flex-col overflow-hidden bg-card"
    data-id="reader-format-panel"
    @pointerdown.stop
  >
    <div
      class="mb-2 mt-2 min-h-0 flex-1 space-y-4 overflow-y-auto px-3"
      :class="THIN_SCROLLBAR_CLASS"
    >
      <SettingGroup v-if="!fontPickerOpen">
        <div>
          <div class="grid grid-cols-2">
            <div class="min-w-0">
              <FontSizeControl
                :model-value="fontSize"
                :default-value="defaultFontSize"
                @update:model-value="onFontSize"
              />
            </div>
            <div class="min-w-0">
              <PageMarginControl
                :model-value="pageMargin"
                :default-value="defaultPageMargin"
                @update:model-value="onPageMargin"
              />
            </div>
          </div>
          <div class="grid grid-cols-2">
            <div class="min-w-0">
              <LineHeightControl
                :model-value="lineHeight"
                :default-value="defaultLineHeight"
                @update:model-value="onLineHeight"
              />
            </div>
            <div class="min-w-0">
              <SettingSlider
                :model-value="paragraphHeight"
                :label="t('reader.paragraphHeight', 'Paragraph spacing')"
                :min="0"
                :max="3"
                :step="0.01"
                :default-value="defaultParagraphHeight"
                :default-label="resetToDefaultLabel"
                @update:model-value="onParagraphHeight"
              />
            </div>
          </div>
        </div>
      </SettingGroup>
      <HtmlFontSettings
        :reader="reader"
        :show-font-size="false"
        :title="t('reader.groupFonts', 'Fonts')"
        @update:picker-open="fontPickerOpen = $event"
      />
      <SettingGroup
        v-if="!fontPickerOpen"
        :title="t('reader.groupTheme', 'Theme')"
      >
        <SettingThemePicker :reader="reader" />
      </SettingGroup>
      <SettingGroup v-if="!fontPickerOpen">
        <SettingNavRow
          data-id="open-all-settings"
          :label="t('reader.allSettings', 'All settings')"
          @click="emit('open-all-settings')"
        />
      </SettingGroup>
    </div>
  </div>
</template>
