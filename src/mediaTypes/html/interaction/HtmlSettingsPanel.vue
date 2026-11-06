<script setup lang="ts">
import { EventNames, type Direction, type Reader, type WritingMode } from '@foxycape/core/kernal'
import type { HtmlOptionKey, HtmlOptions } from '@foxycape/core/mediaTypes/html/HtmlOptions'
import { isVerticalWritingMode } from '@foxycape/core/mediaTypes/html/renderer/layout/resolveLayoutRoute'
import { asCustomHtmlOptions } from '@/mediaTypes/html/CustomHtmlOptions'
import { ContentCssVariables } from '@/mediaTypes/html'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { isTouchUi, useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'
import {
  applyReaderContentTextColorAlpha,
  asReaderThemeProvider,
  getDefaultContentTextColorAlpha,
  isReaderThemeDark,
  parseCssColorAlpha,
  TEXT_BRIGHTNESS_MAX,
  TEXT_BRIGHTNESS_MIN,
  TEXT_BRIGHTNESS_STEP,
} from '@/theme'
import SettingGroup from '@/components/reader-chrome/settings/SettingGroup.vue'
import SettingNavRow from '@/components/reader-chrome/settings/SettingNavRow.vue'
import { SettingSelect } from '@/components/ui/setting-select'
import SettingSlider from '@/components/reader-chrome/settings/SettingSlider.vue'
import SettingSwitch from '@/components/reader-chrome/settings/SettingSwitch.vue'
import SettingThemePicker from '@/components/reader-chrome/settings/SettingThemePicker.vue'
import FontFamilyPicker from '@/components/reader-chrome/settings/FontFamilyPicker.vue'
import FontFamilyNavRow from '@/components/reader-chrome/settings/FontFamilyNavRow.vue'
import FontSizeControl from '@/components/reader-chrome/settings/FontSizeControl.vue'
import LineHeightControl from '@/components/reader-chrome/settings/LineHeightControl.vue'
import PageMarginControl from '@/components/reader-chrome/settings/PageMarginControl.vue'
import TextIndentControl from '@/components/reader-chrome/settings/TextIndentControl.vue'
import { enableHtmlLocalFonts } from './enableHtmlLocalFonts'
import { parseNumeric, useHtmlTypographySettings } from './useHtmlTypographySettings'
import type { HtmlSettingsSubpage, SettingsSubpage } from '@/components/reader-chrome/settings/settingsSubpage'

type ReadingMode = 'scroll' | 'columns'
type ColumnLayout = 'oneColumn' | 'twoColumn' | 'autoColumn'

const props = defineProps<{
  reader: Reader | null
  isCompact?: boolean
}>()

const emit = defineEmits<{
  'update:pickerOpen': [value: boolean]
}>()

const activeSubpage = defineModel<SettingsSubpage | null>('activeSubpage', { default: null })

const isCompactNav = computed(() => props.isCompact === true)
const showNavList = computed(() => isCompactNav.value && !activeSubpage.value)
const groupHeading = (title: string) => (isCompactNav.value && activeSubpage.value ? undefined : title)

const showGroup = (id: HtmlSettingsSubpage) => {
  if (id === 'preview' && isCompactNav.value) {
    return false
  }
  if (!isCompactNav.value) {
    return true
  }
  return activeSubpage.value === id
}

const { t } = useLocale()

const {
  fontSize,
  fontFamilyTitle,
  fontFamilySource,
  fontPickerOpen,
  isFontFamilyHighlight,
  lineHeight,
  enableTextIndent,
  pageMargin,
  pickerFontProvider,
  defaultFontSize,
  defaultLineHeight,
  defaultPageMargin,
  onFontSize,
  onLineHeight,
  onPageMargin,
  onTextIndent,
  openFontPicker,
  closeFontPicker,
  onFontFamilyChanged,
  clearFontFamilyHighlight,
} = useHtmlTypographySettings(() => props.reader)

const fontWeight = ref('normal')
const paragraphHeight = ref(0.5)
const textAlign = ref('start')
const writingMode = ref<WritingMode>('horizontal-tb')
const direction = ref<Direction>('ltr')
const readingMode = ref<ReadingMode>('scroll')
const columnLayout = ref<ColumnLayout>('oneColumn')
const maxColumns = ref('10')
const contentWidth = ref(768)
const enableAutoFitPageWidth = ref(false)
const enableViewHtmlImages = ref(true)
const enableImageBrightness = ref(true)
const contentTextAlpha = ref(getDefaultContentTextColorAlpha())
const isDarkTheme = ref(false)

let paragraphTimer: ReturnType<typeof setTimeout> | undefined
let contentWidthTimer: ReturnType<typeof setTimeout> | undefined
let textBrightnessTimer: ReturnType<typeof setTimeout> | undefined
let unbind: (() => void) | undefined

const getHtmlRenderer = () => {
  const renderer = props.reader?.getRenderer()
  return isHtmlRenderer(renderer) ? renderer : undefined
}

const resolveReadingMode = (): ReadingMode => {
  const htmlOptions = getHtmlRenderer()?.htmlOptions
  if (!htmlOptions || htmlOptions.flipMode === 'scroll') {
    return 'scroll'
  }
  return 'columns'
}

const resolveColumnLayout = (): ColumnLayout => {
  const htmlOptions = getHtmlRenderer()?.htmlOptions
  if (!htmlOptions) {
    return 'oneColumn'
  }
  if (htmlOptions.autoColumns) {
    return 'autoColumn'
  }
  return htmlOptions.columns > 1 ? 'twoColumn' : 'oneColumn'
}

const syncFromRenderer = () => {
  const renderer = getHtmlRenderer()
  if (!renderer) {
    void syncThemeSettings()
    return
  }
  const styles = renderer.styleProvider
  fontWeight.value = styles.getVariableValue(ContentCssVariables.FontWeight) || 'normal'
  paragraphHeight.value = parseNumeric(
    styles.getVariableValue(ContentCssVariables.ParagraphMarginBottom),
    0.5,
  )
  textAlign.value = styles.getVariableValue(ContentCssVariables.TextAlign) || 'start'
  writingMode.value = renderer.writingMode ?? 'horizontal-tb'
  direction.value = renderer.direction ?? 'ltr'
  readingMode.value = resolveReadingMode()
  columnLayout.value = resolveColumnLayout()
  const htmlOptions = renderer.htmlOptions
  maxColumns.value = htmlOptions.maxColumns ? String(htmlOptions.maxColumns) : ''
  enableAutoFitPageWidth.value = !!htmlOptions.enableAutoFitPageWidth
  enableViewHtmlImages.value = asCustomHtmlOptions(htmlOptions).enableViewHtmlImages !== false
  enableImageBrightness.value = asCustomHtmlOptions(htmlOptions).enableImageBrightness !== false
  if (htmlOptions.flipMode === 'scroll') {
    contentWidth.value = htmlOptions.maxScrollContentWidth ?? htmlOptions.columnWidth ?? 768
  } else {
    contentWidth.value = htmlOptions.maxColumnWidth ?? htmlOptions.columnWidth ?? 768
  }
  void syncThemeSettings()
}

const patchHtmlOption = async (key: HtmlOptionKey, value: HtmlOptions[HtmlOptionKey]) => {
  const renderer = getHtmlRenderer()
  const reader = props.reader
  if (!renderer || !reader) {
    return
  }
  renderer.htmlOptions[key] = value as never
  reader.events.emit(EventNames.OptionsChange, key)
}

const applyStyle = async (name: string, value: string) => {
  await applyStyles({ [name]: value })
}

const applyStyles = async (vars: Record<string, string>) => {
  const renderer = getHtmlRenderer()
  const reader = props.reader
  if (!renderer || !reader) {
    return
  }
  await renderer.styleProvider.changeStyles(new Map(Object.entries(vars)))
  reader.events.emit(EventNames.OptionsChange, 'styles')
}

const delay = (timer: ReturnType<typeof setTimeout> | undefined, run: () => void) => {
  if (timer) {
    clearTimeout(timer)
  }
  return setTimeout(run, 120)
}

watch(fontPickerOpen, (open) => {
  emit('update:pickerOpen', open)
})

useHistoryLayer(fontPickerOpen, closeFontPicker)

const onFontWeight = (value: string) => {
  fontWeight.value = value
  void applyStyle(ContentCssVariables.FontWeight, value)
}

const onParagraphHeight = (value: number) => {
  paragraphHeight.value = value
  paragraphTimer = delay(paragraphTimer, () => {
    void applyStyles({
      [ContentCssVariables.ParagraphMarginTop]: `${value}em`,
      [ContentCssVariables.ParagraphMarginBottom]: `${value}em`,
    })
  })
}

const onTextAlign = (value: string) => {
  textAlign.value = value
  void applyStyle(ContentCssVariables.TextAlign, value)
}

const onWritingMode = async (value: string) => {
  const next = value as WritingMode
  writingMode.value = next
  const renderer = getHtmlRenderer()
  if (!renderer) {
    return
  }
  await renderer.layout.changeLayout({ writingMode: next })
}

const onDirection = async (value: string) => {
  const next = value as Direction
  direction.value = next
  const renderer = getHtmlRenderer()
  if (!renderer) {
    return
  }
  await renderer.layout.changeLayout({ direction: next })
}

const applyColumnLayout = async (next: ColumnLayout) => {
  const renderer = getHtmlRenderer()
  if (!renderer) {
    return
  }
  await renderer.layout.changeLayout({
    flipMode: 'page',
    columns: {
      columns: next === 'twoColumn' ? 2 : 1,
      autoColumns: next === 'autoColumn',
    },
  })
}

const onReadingMode = async (value: string) => {
  const next = value as ReadingMode
  readingMode.value = next
  if (next === 'scroll') {
    const renderer = getHtmlRenderer()
    if (!renderer) {
      return
    }
    await renderer.layout.changeLayout({ flipMode: 'scroll' })
    return
  }
  await applyColumnLayout(columnLayout.value)
}

const onColumnLayout = async (value: string) => {
  const next = value as ColumnLayout
  columnLayout.value = next
  await applyColumnLayout(next)
}

const onMaxColumns = (value: string) => {
  maxColumns.value = value
  const columns = parseInt(value, 10)
  void patchHtmlOption('maxColumns', Number.isFinite(columns) && columns > 0 ? columns : 0)
}

const onFitPageWidth = (value: boolean) => {
  enableAutoFitPageWidth.value = value
  void patchHtmlOption('enableAutoFitPageWidth', value)
}

const onContentWidth = (value: number) => {
  contentWidth.value = value
  contentWidthTimer = delay(contentWidthTimer, () => {
    const renderer = getHtmlRenderer()
    if (!renderer) {
      return
    }
    if (renderer.htmlOptions.flipMode === 'scroll') {
      void patchHtmlOption('maxScrollContentWidth', value)
      return
    }
    void patchHtmlOption('maxColumnWidth', value)
  })
}

const onViewImages = (value: boolean) => {
  enableViewHtmlImages.value = value
  const renderer = getHtmlRenderer()
  const reader = props.reader
  if (!renderer || !reader) {
    return
  }
  asCustomHtmlOptions(renderer.htmlOptions).enableViewHtmlImages = value
  reader.events.emit(EventNames.OptionsChange, 'enableViewHtmlImages')
}

const defaultContentTextAlpha = getDefaultContentTextColorAlpha()

const syncThemeSettings = async () => {
  const reader = props.reader
  isDarkTheme.value = isReaderThemeDark(reader?.options.themeName ?? '')
  const provider = asReaderThemeProvider(await reader?.services.get('themeProvider'))
  const theme = provider?.getCurrentTheme()
  if (theme?.colorMode === 'dark') {
    contentTextAlpha.value = parseCssColorAlpha(theme.contentTextColor, defaultContentTextAlpha)
    return
  }
  contentTextAlpha.value = defaultContentTextAlpha
}

const onTextBrightness = (value: number) => {
  contentTextAlpha.value = value
  const reader = props.reader
  if (!reader) {
    return
  }
  textBrightnessTimer = delay(textBrightnessTimer, () => {
    void applyReaderContentTextColorAlpha(reader, value, (other) =>
      isHtmlRenderer(other.getRenderer()),
    )
  })
}

const onImageBrightness = (value: boolean) => {
  enableImageBrightness.value = value
  const renderer = getHtmlRenderer()
  const reader = props.reader
  if (!renderer || !reader) {
    return
  }
  asCustomHtmlOptions(renderer.htmlOptions).enableImageBrightness = value
  reader.events.emit(EventNames.OptionsChange, 'enableImageBrightness')
}

const isVerticalWriting = computed(() => isVerticalWritingMode(writingMode.value))

const readingModeOptions = computed(() => [
  { value: 'scroll', label: t('reader.layoutScroll', 'Scroll') },
  { value: 'columns', label: t('reader.layoutColumns', 'Pages') },
])

const columnLayoutOptions = computed(() => [
  { value: 'oneColumn', label: t('reader.layoutOne', 'Single page') },
  { value: 'twoColumn', label: t('reader.layoutTwo', 'Two pages') },
  { value: 'autoColumn', label: t('reader.layoutAuto', 'Auto pages') },
])

const fontWeightOptions = computed(() => [
  { value: '300', label: t('reader.fontWeightLight', 'Light') },
  { value: 'normal', label: t('reader.fontWeightNormal', 'Regular') },
  { value: 'bold', label: t('reader.fontWeightBold', 'Bold') },
])

const textAlignOptions = computed(() => [
  { value: 'start', label: t('reader.alignAuto', 'Auto') },
  { value: 'left', label: t('reader.alignLeft', 'Left') },
  { value: 'justify', label: t('reader.alignJustify', 'Justify') },
  { value: 'center', label: t('reader.alignCenter', 'Center') },
  { value: 'right', label: t('reader.alignRight', 'Right') },
])

const writingModeOptions = computed(() => [
  { value: 'horizontal-tb', label: t('reader.writingModeHorizontal', 'Horizontal') },
  { value: 'vertical-rl', label: t('reader.writingModeVerticalRl', 'Vertical, right to left') },
  { value: 'vertical-lr', label: t('reader.writingModeVerticalLr', 'Vertical, left to right') },
])

const directionOptions = computed(() => [
  { value: 'ltr', label: t('reader.directionLtr', 'Left to right') },
  { value: 'rtl', label: t('reader.directionRtl', 'Right to left') },
])

const maxColumnOptions = computed(() => [
  { value: '', label: t('reader.unlimited', 'Unlimited') },
  ...Array.from({ length: 9 }, (_, index) => {
    const value = String(index + 2)
    return { value, label: value }
  }),
])

const resetToDefaultLabel = computed(() => t('reader.resetToDefault', 'Default'))
const viewImagesDesc = computed(() =>
  isTouchUi()
    ? t('reader.allowViewHtmlImagesTapDesc', 'When enabled, tap an image to preview it')
    : t('reader.allowViewHtmlImagesDesc', 'When enabled, a toolbar appears when you hover an image'),
)
const defaultParagraphHeight = computed(() =>
  parseNumeric(
    getHtmlRenderer()?.styleProvider.getDefaultVariableValue(ContentCssVariables.ParagraphMarginBottom),
    0.5,
  ),
)
const defaultContentWidth = computed(() => getHtmlRenderer()?.htmlOptions.columnWidth ?? 768)

const bindReader = (reader: Reader | null) => {
  unbind?.()
  unbind = undefined
  if (!reader?.events) {
    return
  }
  const onLayout = () => {
    syncFromRenderer()
  }
  const onThemeChange = () => {
    void syncThemeSettings()
  }
  reader.events.on(EventNames.LayoutChange, onLayout)
  reader.events.on(EventNames.RendererLoad, onLayout)
  reader.events.on(EventNames.ThemeChange, onThemeChange)
  unbind = () => {
    reader.events.off(EventNames.LayoutChange, onLayout)
    reader.events.off(EventNames.RendererLoad, onLayout)
    reader.events.off(EventNames.ThemeChange, onThemeChange)
  }
}

watch(
  () => props.reader,
  (reader) => {
    bindReader(reader)
    syncFromRenderer()
  },
  { immediate: true },
)

const onHtmlLocalFonts = (enabled: boolean) => {
  if (props.reader) {
    enableHtmlLocalFonts(props.reader, enabled)
  }
}

onBeforeUnmount(() => {
  emit('update:pickerOpen', false)
  unbind?.()
  if (paragraphTimer) {
    clearTimeout(paragraphTimer)
  }
  if (contentWidthTimer) {
    clearTimeout(contentWidthTimer)
  }
  if (textBrightnessTimer) {
    clearTimeout(textBrightnessTimer)
  }
})
</script>

<template>
  <FontFamilyPicker
    v-if="fontPickerOpen && reader && pickerFontProvider"
    :reader="reader"
    :font-provider="pickerFontProvider"
    :show-font-size="false"
    :change-local-fonts="onHtmlLocalFonts"
    @close="closeFontPicker"
    @changed="onFontFamilyChanged"
  />
  <div
    v-else
    class="flex flex-col gap-4"
  >
    <SettingGroup v-if="showNavList">
      <SettingNavRow
        :label="t('reader.groupFonts', 'Fonts')"
        :description="t('reader.groupFontsDesc', 'Typeface, size, and weight')"
        @click="activeSubpage = 'fonts'"
      />
      <SettingNavRow
        :label="t('reader.groupLayout', 'Layout')"
        :description="t('reader.groupLayoutDesc', 'Reading mode, pages, and writing direction')"
        @click="activeSubpage = 'layout'"
      />
      <SettingNavRow
        :label="t('reader.groupParagraph', 'Line · Paragraph · Margin')"
        :description="t('reader.groupParagraphDesc', 'Line height, spacing, page margin, alignment, and first-line indent')"
        @click="activeSubpage = 'paragraph'"
      />
      <SettingNavRow
        :label="t('reader.groupTheme', 'Theme')"
        @click="activeSubpage = 'theme'"
      />
    </SettingGroup>
    <SettingGroup
      v-if="showGroup('fonts')"
      :title="groupHeading(t('reader.groupFonts', 'Fonts'))"
    >
      <FontFamilyNavRow
        :font-family-title="fontFamilyTitle"
        :font-family-source="fontFamilySource"
        :highlight="isFontFamilyHighlight"
        @click="openFontPicker"
        @animationend="clearFontFamilyHighlight"
      />
      <FontSizeControl
        :model-value="fontSize"
        :default-value="defaultFontSize"
        @update:model-value="onFontSize"
      />
      <SettingSelect
        :model-value="fontWeight"
        :label="t('reader.fontWeight', 'Font weight')"
        :options="fontWeightOptions"
        @update:model-value="onFontWeight"
      />
    </SettingGroup>
    <SettingGroup
      v-if="showGroup('layout')"
      :title="groupHeading(t('reader.groupLayout', 'Layout'))"
    >
      <SettingSelect
        :model-value="readingMode"
        :label="t('reader.layout', 'Reading mode')"
        :options="readingModeOptions"
        @update:model-value="onReadingMode"
      />
      <SettingSelect
        v-if="readingMode === 'columns'"
        :model-value="columnLayout"
        :label="t('reader.columnLayout', 'Page layout')"
        :description="columnLayout === 'autoColumn' ? t('reader.layoutAutoDesc', 'Pages are split automatically based on screen width') : undefined"
        :options="columnLayoutOptions"
        :disabled="isVerticalWriting"
        @update:model-value="onColumnLayout"
      />
      <SettingSelect
        v-if="readingMode === 'columns' && columnLayout === 'autoColumn' && !isCompactNav"
        :model-value="maxColumns"
        :label="t('reader.maxColumns', 'Max pages per screen')"
        :options="maxColumnOptions"
        @update:model-value="onMaxColumns"
      />
      <SettingSelect
        :model-value="writingMode"
        :label="t('reader.writingMode', 'Writing direction')"
        :options="writingModeOptions"
        @update:model-value="onWritingMode"
      />
      <SettingSelect
        :model-value="direction"
        :label="t('reader.textDirection', 'Text direction')"
        :options="directionOptions"
        @update:model-value="onDirection"
      />
      <SettingSwitch
        v-if="readingMode === 'scroll' && !isCompactNav"
        :model-value="enableAutoFitPageWidth"
        :label="t('reader.fitPageWidth', 'Fit page width')"
        @update:model-value="onFitPageWidth"
      />
      <SettingSlider
        v-if="!isCompactNav"
        :model-value="contentWidth"
        :label="readingMode === 'scroll' ? t('reader.pageWidth', 'Page width') : t('reader.columnWidth', 'Page width')"
        :min="576"
        :max="1728"
        :step="8"
        :disabled="readingMode === 'scroll' && enableAutoFitPageWidth"
        :default-value="defaultContentWidth"
        :default-label="resetToDefaultLabel"
        @update:model-value="onContentWidth"
      />
    </SettingGroup>
    <SettingGroup
      v-if="showGroup('paragraph')"
      :title="groupHeading(t('reader.groupParagraph', 'Line · Paragraph · Margin'))"
    >
      <LineHeightControl
        :model-value="lineHeight"
        :default-value="defaultLineHeight"
        @update:model-value="onLineHeight"
      />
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
      <PageMarginControl
        :model-value="pageMargin"
        :default-value="defaultPageMargin"
        @update:model-value="onPageMargin"
      />
      <SettingSelect
        :model-value="textAlign"
        :label="t('reader.textAlign', 'Text alignment')"
        :options="textAlignOptions"
        @update:model-value="onTextAlign"
      />
      <TextIndentControl
        :model-value="enableTextIndent"
        @update:model-value="onTextIndent"
      />
    </SettingGroup>
    <SettingGroup
      v-if="showGroup('theme')"
      :title="groupHeading(t('reader.groupTheme', 'Theme'))"
    >
      <SettingThemePicker :reader="reader" />
      <SettingSlider
        :model-value="contentTextAlpha"
        :label="t('reader.textBrightness', 'Text brightness')"
        :description="t('reader.textBrightnessDisabledDesc', 'Available in the dark theme only')"
        :min="TEXT_BRIGHTNESS_MIN"
        :max="TEXT_BRIGHTNESS_MAX"
        :step="TEXT_BRIGHTNESS_STEP"
        :disabled="!isDarkTheme"
        :default-value="defaultContentTextAlpha"
        :default-label="resetToDefaultLabel"
        @update:model-value="onTextBrightness"
      />
      <SettingSwitch
        :model-value="enableImageBrightness"
        :label="t('reader.imageBrightness', 'Image brightness')"
        :description="t('reader.imageBrightnessTip', 'When enabled, image brightness follows text brightness. Available in the dark theme only.')"
        :disabled="!isDarkTheme"
        @update:model-value="onImageBrightness"
      />
    </SettingGroup>
    <SettingGroup
      v-if="showGroup('preview')"
      :title="groupHeading(t('reader.groupPreview', 'Images'))"
    >
      <SettingSwitch
        :model-value="enableViewHtmlImages"
        :label="t('reader.allowViewHtmlImages', 'Allow viewing document images')"
        :description="viewImagesDesc"
        @update:model-value="onViewImages"
      />
    </SettingGroup>
  </div>
</template>
