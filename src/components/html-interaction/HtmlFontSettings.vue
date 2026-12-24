<script setup lang="ts">
import { EventNames, type IFontLoader, type Reader } from '@foxycape/core/kernal'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { ContentCssVariables } from '@/mediaTypes/html'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'
import FontFamilyNavRow from '@/components/reader-settings/FontFamilyNavRow.vue'
import FontFamilyPicker from '@/components/reader-settings/FontFamilyPicker.vue'
import FontSizeControl from '@/components/reader-settings/FontSizeControl.vue'
import SettingGroup from '@/components/reader-settings/SettingGroup.vue'
import { SettingSelect } from '@/components/ui/setting-select'
import { enableHtmlLocalFonts } from '@/mediaTypes/html/interaction/enableHtmlLocalFonts'
import { useHtmlTypographySettings } from '@/components/html-interaction/useHtmlTypographySettings'

const props = withDefaults(defineProps<{
  reader: Reader | null
  fontLoader: IFontLoader
  showFontSize?: boolean
  title?: string
}>(), {
  showFontSize: true,
})

const emit = defineEmits<{
  'update:pickerOpen': [value: boolean]
}>()

const { t } = useLocale()

const {
  fontSize,
  fontFamilyTitle,
  fontFamilySource,
  fontPickerOpen,
  isFontFamilyHighlight,
  pickerFontProvider,
  defaultFontSize,
  onFontSize,
  openFontPicker,
  closeFontPicker,
  onFontFamilyChanged,
  clearFontFamilyHighlight,
} = useHtmlTypographySettings(() => props.reader, props.fontLoader)

const fontWeight = ref('normal')

const fontWeightOptions = computed(() => [
  { value: '300', label: t('reader.fontWeightLight', 'Light') },
  { value: 'normal', label: t('reader.fontWeightNormal', 'Regular') },
  { value: 'bold', label: t('reader.fontWeightBold', 'Bold') },
])

const getHtmlRenderer = () => {
  const renderer = props.reader?.getRenderer()
  return isHtmlRenderer(renderer) ? renderer : undefined
}

const syncFontWeight = () => {
  const renderer = getHtmlRenderer()
  if (!renderer) {
    return
  }
  fontWeight.value = renderer.styleProvider.getVariableValue(ContentCssVariables.FontWeight) || 'normal'
}

const onFontWeight = (value: string) => {
  fontWeight.value = value
  const renderer = getHtmlRenderer()
  const reader = props.reader
  if (!renderer || !reader) {
    return
  }
  void renderer.styleProvider.changeStyles(new Map([[ContentCssVariables.FontWeight, value]])).then(() => {
    reader.events.emit(EventNames.OptionsChange, 'styles')
  })
}

const onHtmlLocalFonts = (enabled: boolean) => {
  if (props.reader) {
    enableHtmlLocalFonts(props.reader, enabled)
  }
}

watch(fontPickerOpen, (open) => {
  emit('update:pickerOpen', open)
})

useHistoryLayer(fontPickerOpen, closeFontPicker)

let unbind: (() => void) | undefined

const bindReader = (reader: Reader | null) => {
  unbind?.()
  unbind = undefined
  syncFontWeight()
  if (!reader?.events) {
    return
  }
  const onLayout = () => {
    syncFontWeight()
  }
  reader.events.on(EventNames.LayoutChange, onLayout)
  reader.events.on(EventNames.RendererLoad, onLayout)
  unbind = () => {
    reader.events.off(EventNames.LayoutChange, onLayout)
    reader.events.off(EventNames.RendererLoad, onLayout)
  }
}

watch(
  () => props.reader,
  (reader) => {
    bindReader(reader)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  emit('update:pickerOpen', false)
  unbind?.()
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
  <SettingGroup
    v-else
    :title="title"
  >
    <FontFamilyNavRow
      :font-family-title="fontFamilyTitle"
      :font-family-source="fontFamilySource"
      :highlight="isFontFamilyHighlight"
      @click="openFontPicker"
      @animationend="clearFontFamilyHighlight"
    />
    <FontSizeControl
      v-if="showFontSize"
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
</template>
