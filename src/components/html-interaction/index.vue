<script setup lang="ts">
import type { Reader } from '@foxycape/core/kernal'
import { inject, onBeforeUnmount, watchEffect } from 'vue'
import { useLocale } from '@/i18n'
import { FORMAT_CHROME_KEY } from '@/reader-api/interaction/formatChrome'
import { useBookTextDirection, useReaderChromeDirection } from '@/components/html-interaction/useBookTextDirection'
import { createHtmlClickFormat } from '@/mediaTypes/html/interaction/htmlClickFormat'
import {
  bindHtmlInput,
  mapHtmlTtsOffset,
  readHtmlFlipState,
  readHtmlLanguageSample,
  readHtmlProgress,
  readHtmlVisibleDocUrl,
} from '@/mediaTypes/html/interaction/htmlFormatChrome'
import HtmlQuickFormatPanel from './HtmlQuickFormatPanel.vue'
import HtmlSettingsPanel from './HtmlSettingsPanel.vue'
import HtmlFootnotePopover from './HtmlFootnotePopover.vue'
import { useHtmlFootnote } from '@/components/html-interaction/useHtmlFootnote'

const props = defineProps<{
  reader: Reader | null
}>()

const formatChrome = inject(FORMAT_CHROME_KEY)
const { t } = useLocale()
const bookTextDir = useBookTextDirection(() => props.reader)
const chromeTextDir = useReaderChromeDirection(() => props.reader)
const { close: closeFootnote } = useHtmlFootnote(() => props.reader)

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
      closeFootnote()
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
