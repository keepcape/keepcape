<script setup lang="ts">
import { ref } from 'vue'

const hostEl = ref<HTMLElement | null>(null)

defineExpose({ hostEl })
</script>

<template>
  <div
    ref="hostEl"
    data-id="reader-root"
    class="h-full w-full overflow-hidden ps-content-safe-l pe-content-safe-r"
  />
</template>
