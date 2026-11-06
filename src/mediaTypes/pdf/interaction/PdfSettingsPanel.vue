<script setup lang="ts">
import { EventNames, type Reader } from '@foxycape/core/kernal'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import type {
  PdfScrollMode,
  PdfSpreadMode,
} from '@foxycape/core/mediaTypes/pdf/renderer/layout/IPdfRendererLayout'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { isTouchUi } from '@/composables'
import { useLocale } from '@/i18n'
import { isCustomPdfRenderer } from '@/mediaTypes/pdf/CustomPdfRenderer'
import { isPdfRenderer } from '@/mediaTypes/pdf/isPdfRenderer'
import {
  applyReaderContentTextColorAlpha,
  asReaderThemeProvider,
  getDefaultContentTextColorAlpha,
  isReaderThemeDark,
  parseCssColorAlpha,
  pickContentTextColorAlpha,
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
import type { PdfSettingsSubpage, SettingsSubpage } from '@/components/reader-chrome/settings/settingsSubpage'

const props = defineProps<{
  reader: Reader | null
  isCompact?: boolean
}>()

const activeSubpage = defineModel<SettingsSubpage | null>('activeSubpage', { default: null })

const isCompactNav = computed(() => props.isCompact === true)
const showNavList = computed(() => isCompactNav.value && !activeSubpage.value)
const groupHeading = (title: string) => (isCompactNav.value && activeSubpage.value ? undefined : title)

const showGroup = (id: PdfSettingsSubpage | 'preview') => {
  if (!isCompactNav.value) {
    return true
  }
  if (id === 'preview') {
    return !activeSubpage.value
  }
  return activeSubpage.value === id
}

const { t } = useLocale()

const enableViewPdfImages = ref(true)
const enableViewWholePagePdfImages = ref(false)
const enablePdfThemeColorRemap = ref(true)
const scrollMode = ref<PdfScrollMode>('vertical')
const spreadMode = ref<PdfSpreadMode>('single')
const removeHorizonalMargin = ref(false)
const contentTextAlpha = ref(getDefaultContentTextColorAlpha())
const isDarkTheme = ref(false)
const defaultContentTextAlpha = getDefaultContentTextColorAlpha()
let unbind: (() => void) | undefined
let textBrightnessTimer: ReturnType<typeof setTimeout> | undefined

const getPdfRenderer = () => {
  const renderer = props.reader?.getRenderer()
  return isPdfRenderer(renderer) ? renderer : undefined
}

const getCustomRenderer = () => {
  const renderer = getPdfRenderer()
  return isCustomPdfRenderer(renderer) ? renderer : undefined
}

const syncFromRenderer = () => {
  const renderer = getPdfRenderer()
  if (!renderer) {
    void syncThemeSettings()
    return
  }
  scrollMode.value = renderer.layout.scrollMode
  spreadMode.value = renderer.layout.spreadMode
  const custom = getCustomRenderer()
  if (custom) {
    const options = custom.getCustomOptions()
    enableViewPdfImages.value = options.enableViewPdfImages !== false
    enableViewWholePagePdfImages.value = !!options.enableViewWholePagePdfImages
    enablePdfThemeColorRemap.value = options.enablePdfThemeColorRemap
    removeHorizonalMargin.value = !!options.removeHorizonalMargin
  }
  void syncThemeSettings()
}

const onViewImages = async (value: boolean) => {
  enableViewPdfImages.value = value
  const renderer = getPdfRenderer()
  await getCustomRenderer()?.applyViewPreferences({ enableViewPdfImages: value })
  renderer?.owner.events.emit(EventNames.OptionsChange, 'enableViewPdfImages')
}

const onViewWholePageImages = async (value: boolean) => {
  enableViewWholePagePdfImages.value = value
  const renderer = getPdfRenderer()
  await getCustomRenderer()?.applyViewPreferences({ enableViewWholePagePdfImages: value })
  renderer?.owner.events.emit(EventNames.OptionsChange, 'enableViewWholePagePdfImages')
}

const applyThemeRemapToAllPdfReaders = async (value: boolean) => {
  for (const other of ReaderHub.readers) {
    if (other.disposed) {
      continue
    }
    const renderer = other.getRenderer()
    if (!isCustomPdfRenderer(renderer)) {
      continue
    }
    if (renderer.getCustomOptions().enablePdfThemeColorRemap === value) {
      continue
    }
    await renderer.applyViewPreferences({ enablePdfThemeColorRemap: value })
  }
}

const onAdaptPdfToTheme = async (value: boolean) => {
  enablePdfThemeColorRemap.value = value
  await applyThemeRemapToAllPdfReaders(value)
  props.reader?.events.emit(EventNames.OptionsChange, 'enablePdfThemeColorRemap')
}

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

const isPdfReader = (reader: Reader) => isPdfRenderer(reader.getRenderer())

const onTextBrightness = (value: number) => {
  contentTextAlpha.value = value
  const reader = props.reader
  if (!reader) {
    return
  }
  if (textBrightnessTimer) {
    clearTimeout(textBrightnessTimer)
  }
  textBrightnessTimer = setTimeout(() => {
    void (async () => {
      const next = pickContentTextColorAlpha(value)
      for (const other of ReaderHub.readers) {
        if (other.disposed || !isPdfReader(other)) {
          continue
        }
        const renderer = other.getRenderer()
        if (isCustomPdfRenderer(renderer)) {
          renderer.getCustomOptions().contentTextColorAlpha = next
        }
      }
      await applyReaderContentTextColorAlpha(reader, value, isPdfReader)
    })()
  }, 120)
}

const preservePdfPage = (run: () => void) => {
  const renderer = getPdfRenderer()
  if (!renderer) {
    return
  }
  const currentPage = renderer.currentPage
  run()
  renderer.setCurrentPage(currentPage, true)
}

const onScrollMode = (value: string) => {
  const next = value as PdfScrollMode
  scrollMode.value = next
  preservePdfPage(() => {
    getPdfRenderer()?.layout.changeScrollMode(next)
  })
}

const onSpreadMode = (value: string) => {
  const next = value as PdfSpreadMode
  spreadMode.value = next
  preservePdfPage(() => {
    getPdfRenderer()?.layout.changeSpreadMode(next)
  })
}

const onRemoveMargin = (value: boolean) => {
  removeHorizonalMargin.value = value
  const custom = getCustomRenderer()
  const renderer = getPdfRenderer()
  if (!custom || !renderer) {
    return
  }
  preservePdfPage(() => {
    custom.getCustomOptions().removeHorizonalMargin = value
    custom.getPdfViewer().refresh()
  })
  renderer.owner.events.emit(EventNames.OptionsChange, 'removeHorizonalMargin')
}

const rotate = (delta: number) => {
  const renderer = getPdfRenderer()
  if (!renderer) {
    return
  }
  const currentPage = renderer.currentPage
  renderer.layout.rotatePages(delta)
  renderer.setCurrentPage(currentPage, true)
}

const isSpreadDisabled = computed(() => scrollMode.value === 'horizontal')
const isRemoveMarginDisabled = computed(
  () => isSpreadDisabled.value || spreadMode.value === 'single',
)
const isTextBrightnessEnabled = computed(
  () => isDarkTheme.value && enablePdfThemeColorRemap.value,
)
const viewImagesDesc = computed(() =>
  isTouchUi()
    ? t('reader.allowViewHtmlImagesTapDesc', 'When enabled, tap an image to preview it')
    : t('reader.allowViewHtmlImagesDesc', 'When enabled, a toolbar appears when you hover an image'),
)
const viewWholePageImagesDesc = computed(() =>
  isTouchUi()
    ? t(
        'reader.allowViewWholePageImageTapDesc',
        'When enabled, tap a full-page image in the PDF to preview it',
      )
    : t(
        'reader.allowViewWholePageImageDesc',
        'When enabled, a toolbar appears if an image inside the PDF matches the page size',
      ),
)

const scrollModeOptions = computed(() => [
  { value: 'vertical', label: t('reader.pdfScrollVertical', 'Vertical scroll') },
  { value: 'horizontal', label: t('reader.pdfScrollHorizontal', 'Horizontal scroll') },
])

const spreadModeOptions = computed(() => [
  { value: 'single', label: t('reader.pdfSpreadSingle', 'Single page') },
  { value: 'double', label: t('reader.pdfSpreadDouble', 'Two pages') },
  { value: 'doubleBook', label: t('reader.pdfSpreadBook', 'Book') },
])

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

onBeforeUnmount(() => {
  unbind?.()
  if (textBrightnessTimer) {
    clearTimeout(textBrightnessTimer)
  }
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <SettingGroup v-if="showNavList">
      <SettingNavRow
        :label="t('reader.groupLayout', 'Layout')"
        @click="activeSubpage = 'pdf-layout'"
      />
      <SettingNavRow
        :label="t('reader.groupTheme', 'Theme')"
        @click="activeSubpage = 'pdf-theme'"
      />
    </SettingGroup>
    <SettingGroup
      v-if="showGroup('pdf-layout')"
      :title="groupHeading(t('reader.groupLayout', 'Layout'))"
    >
      <SettingSelect
        :model-value="scrollMode"
        :label="t('reader.layout', 'Reading mode')"
        :options="scrollModeOptions"
        @update:model-value="onScrollMode"
      />
      <SettingSelect
        :model-value="spreadMode"
        :label="t('reader.pdfPageView', 'Page view')"
        :options="spreadModeOptions"
        :disabled="isSpreadDisabled"
        @update:model-value="onSpreadMode"
      />
      <!-- <SettingSwitch
        :model-value="removeHorizonalMargin"
        :label="t('reader.removePageMargin', 'Remove page gap')"
        :description="t('reader.removePageMarginDesc', 'Available in two-page view only')"
        :disabled="isRemoveMarginDisabled"
        @update:model-value="onRemoveMargin"
      /> -->
      <div class="grid grid-cols-2 gap-2 px-3 py-2.5">
        <button
          class="rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground hover:bg-accent"
          type="button"
          @click="rotate(-90)"
        >
          {{ t('reader.rotateCcw', 'Rotate 90° counterclockwise') }}
        </button>
        <button
          class="rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground hover:bg-accent"
          type="button"
          @click="rotate(90)"
        >
          {{ t('reader.rotateCw', 'Rotate 90° clockwise') }}
        </button>
      </div>
    </SettingGroup>
    <SettingGroup
      v-if="showGroup('pdf-theme')"
      :title="groupHeading(t('reader.groupTheme', 'Theme'))"
    >
      <SettingThemePicker :reader="reader" />
      <SettingSwitch
        :model-value="enablePdfThemeColorRemap"
        :label="t('reader.adaptPdfToTheme', 'Follow theme')"
        :badge="t('reader.beta', 'BETA')"
        :description="t('reader.adaptPdfToThemeDesc', 'When enabled, PDF page colors adapt to the current theme.')"
        @update:model-value="onAdaptPdfToTheme"
      />
      <SettingSlider
        :model-value="contentTextAlpha"
        :label="t('reader.textBrightness', 'Text brightness')"
        :description="t('reader.textBrightnessDisabledDesc', 'Available in the dark theme only')"
        :min="TEXT_BRIGHTNESS_MIN"
        :max="TEXT_BRIGHTNESS_MAX"
        :step="TEXT_BRIGHTNESS_STEP"
        :disabled="!isTextBrightnessEnabled"
        :default-value="defaultContentTextAlpha"
        :default-label="t('reader.resetToDefault', 'Default')"
        @update:model-value="onTextBrightness"
      />
    </SettingGroup>
    <SettingGroup
      v-if="showGroup('preview')"
      :title="groupHeading(t('reader.groupPreview', 'Images'))"
    >
      <SettingSwitch
        :model-value="enableViewPdfImages"
        :label="t('reader.allowViewHtmlImages', 'Allow viewing document images')"
        :description="viewImagesDesc"
        @update:model-value="onViewImages"
      />
      <SettingSwitch
        :model-value="enableViewWholePagePdfImages"
        :label="t('reader.allowViewWholePageImage', 'Allow viewing full-page images')"
        :description="viewWholePageImagesDesc"
        @update:model-value="onViewWholePageImages"
      />
    </SettingGroup>
  </div>
</template>
