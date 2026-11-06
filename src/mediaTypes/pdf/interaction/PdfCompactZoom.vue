<script setup lang="ts">
import type { Reader } from '@foxycape/core/kernal'
import PdfZoomControls from './PdfZoomControls.vue'

defineProps<{
  reader: Reader | null
}>()
</script>

<template>
  <PdfZoomControls
    v-if="reader"
    variant="compact"
    :reader="reader"
  />
</template>
