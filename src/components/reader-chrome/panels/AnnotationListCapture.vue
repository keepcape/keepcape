<script setup lang="ts">
import { ref } from 'vue'

defineProps<{
  width: number
  background: string
}>()

const element = ref<HTMLElement | null>(null)

defineExpose({ element })
</script>

<template>
  <div
    ref="element"
    class="annotation-list-capture"
    :style="{ width: `${width}px`, background }"
    aria-hidden="true"
  >
    <slot />
  </div>
</template>

<style scoped>
.annotation-list-capture {
  position: fixed;
  top: 0;
  left: -10000px;
  z-index: -1;
  pointer-events: none;
}

.annotation-list-capture :deep(button) {
  visibility: hidden;
}
</style>
