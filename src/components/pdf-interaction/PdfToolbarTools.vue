<script setup lang="ts">
import type { Reader } from '@foxycape/core/kernal'
import PdfPagePicker from './PdfPagePicker.vue'
import PdfZoomControls from './PdfZoomControls.vue'

defineProps<{
  reader: Reader | null
}>()
</script>

<template>
  <div v-if="reader" class="flex items-center gap-1">
    <PdfPagePicker :reader="reader" />
    <PdfZoomControls :reader="reader" />
  </div>
</template>
