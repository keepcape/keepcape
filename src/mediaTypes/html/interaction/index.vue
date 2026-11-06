<script setup lang="ts">
import type { Reader } from '@foxycape/core/kernal'
import { inject, onBeforeUnmount, watchEffect } from 'vue'
import { useLocale } from '@/i18n'
import { FORMAT_CHROME_KEY } from '@/components/reader-chrome/interaction/formatChrome'
import { useBookTextDirection, useReaderChromeDirection } from '@/mediaTypes/html/flip/bookTextDirection'
import { createHtmlClickFormat } from './htmlClickFormat'
import {
  bindHtmlInput,
  mapHtmlTtsOffset,
  readHtmlFlipState,
  readHtmlLanguageSample,
  readHtmlProgress,
  readHtmlVisibleDocUrl,
} from './htmlFormatChrome'
import HtmlQuickFormatPanel from './HtmlQuickFormatPanel.vue'
import HtmlSettingsPanel from './HtmlSettingsPanel.vue'
import HtmlFootnotePopover from './HtmlFootnotePopover.vue'
import { closeHtmlFootnote } from './htmlFootnoteState'

const props = defineProps<{
  reader: Reader | null
}>()

const formatChrome = inject(FORMAT_CHROME_KEY)
const { t } = useLocale()
const bookTextDir = useBookTextDirection(() => props.reader)
const chromeTextDir = useReaderChromeDirection(() => props.reader)

watchEffect(() => {
  if (!formatChrome) {
    return
  }
  formatChrome.value = {
    bookTextDirection: bookTextDir.value,
    chromeTextDirection: chromeTextDir.value,
    supportsReadingFormat: true,
    supportsZoom: false,
    trackTtsExtract: false,
    showThumbnails: false,
    readProgress: (reader) => readHtmlProgress(reader, t),
    readFlipState: readHtmlFlipState,
    bindInput: bindHtmlInput,
    createClickFormat: createHtmlClickFormat,
    readVisibleDocUrl: readHtmlVisibleDocUrl,
    readLanguageSample: readHtmlLanguageSample,
    mapTtsOffset: mapHtmlTtsOffset,
    settings: HtmlSettingsPanel,
    format: HtmlQuickFormatPanel,
    overlay: HtmlFootnotePopover,
    dismissOverlay: () => {
      const current = props.reader
      if (current) {
        closeHtmlFootnote(current)
      }
    },
  }
})

onBeforeUnmount(() => {
  if (formatChrome && formatChrome.value?.settings === HtmlSettingsPanel) {
    formatChrome.value = null
  }
})
</script>

<template />
