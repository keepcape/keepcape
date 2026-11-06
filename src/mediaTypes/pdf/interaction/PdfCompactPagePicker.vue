<script setup lang="ts">
import type { Reader } from '@foxycape/core/kernal'
import PdfPagePicker from './PdfPagePicker.vue'

defineProps<{
  reader: Reader | null
}>()
</script>

<template>
  <PdfPagePicker
    v-if="reader"
    variant="compact"
    :reader="reader"
  />
</template>
