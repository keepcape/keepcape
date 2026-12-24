<script setup lang="ts">
import type { Reader } from '@foxycape/core/kernal'
import { computed, inject, onBeforeUnmount, watchEffect } from 'vue'
import { useLocale } from '@/i18n'
import { FORMAT_CHROME_KEY } from '@/reader-api/interaction/formatChrome'
import { resolveUiTextDirection } from '@/reader-api/textDirection'
import { createPdfClickFormat } from '@/mediaTypes/pdf/interaction/pdfClickFormat'
import {
  bindPdfInput,
  mapPdfTtsOffset,
  readPdfFlipState,
  readPdfLanguageSample,
  readPdfProgress,
  readPdfVisibleDocUrl,
} from '@/mediaTypes/pdf/interaction/pdfFormatChrome'
import PdfCompactPagePicker from './PdfCompactPagePicker.vue'
import PdfCompactZoom from './PdfCompactZoom.vue'
import PdfSettingsPanel from './PdfSettingsPanel.vue'
import PdfThumbnailPanel from './PdfThumbnailPanel.vue'
import PdfToolbarTools from './PdfToolbarTools.vue'

const props = defineProps<{
  reader: Reader | null
}>()

const formatChrome = inject(FORMAT_CHROME_KEY)
const { t, language } = useLocale()
const chromeTextDir = computed(() => {
  void language.value
  void props.reader
  return resolveUiTextDirection()
})

watchEffect(() => {
  if (!formatChrome) {
    return
  }
  formatChrome.value = {
    bookTextDirection: 'ltr',
    chromeTextDirection: chromeTextDir.value,
    supportsReadingFormat: false,
    supportsZoom: true,
    trackTtsExtract: true,
    showThumbnails: true,
    readProgress: (reader) => readPdfProgress(reader, t),
    readFlipState: readPdfFlipState,
    bindInput: bindPdfInput,
    createClickFormat: createPdfClickFormat,
    readVisibleDocUrl: readPdfVisibleDocUrl,
    readLanguageSample: readPdfLanguageSample,
    mapTtsOffset: mapPdfTtsOffset,
    tools: PdfToolbarTools,
    zoom: PdfCompactZoom,
    progressExtra: PdfCompactPagePicker,
    settings: PdfSettingsPanel,
    thumbnails: PdfThumbnailPanel,
  }
})

onBeforeUnmount(() => {
  if (formatChrome && formatChrome.value?.settings === PdfSettingsPanel) {
    formatChrome.value = null
  }
})
</script>

<template />
