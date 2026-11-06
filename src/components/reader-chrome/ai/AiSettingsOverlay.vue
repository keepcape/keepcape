<script setup lang="ts">
import { computed, useAttrs } from 'vue'
import { AppOverlay } from '@/components/ui/overlay'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    open: boolean
    fromX?: number
    fromY?: number
    overlayClass?: string
  }>(),
  { overlayClass: 'z-50' },
)

const emit = defineEmits<{
  close: []
}>()

const attrs = useAttrs()
const overlayId = computed(() => {
  const id = attrs['data-id']
  return typeof id === 'string' ? id : undefined
})
</script>

<template>
  <Transition name="ai-settings-overlay">
    <AppOverlay
      v-if="props.open"
      inline
      :overlay-id="overlayId"
      :overlay-class="props.overlayClass"
      backdrop-class="ai-settings-overlay-backdrop bg-black/20"
      content-class="items-center justify-center"
      :style="{
        '--from-x': `${props.fromX ?? 0}px`,
        '--from-y': `${props.fromY ?? 0}px`,
      }"
      @close="emit('close')"
    >
      <div class="ai-settings-overlay-dialog relative z-10">
        <slot />
      </div>
    </AppOverlay>
  </Transition>
</template>

<style scoped>
.ai-settings-overlay-enter-active :deep(.ai-settings-overlay-backdrop),
.ai-settings-overlay-leave-active :deep(.ai-settings-overlay-backdrop) {
  transition: opacity 0.22s ease;
}

.ai-settings-overlay-enter-from :deep(.ai-settings-overlay-backdrop),
.ai-settings-overlay-leave-to :deep(.ai-settings-overlay-backdrop) {
  opacity: 0;
}

.ai-settings-overlay-enter-active .ai-settings-overlay-dialog {
  transition:
    transform 0.32s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.2s ease;
}

.ai-settings-overlay-leave-active .ai-settings-overlay-dialog {
  transition:
    transform 0.2s cubic-bezier(0.4, 0, 1, 1),
    opacity 0.16s ease;
}

.ai-settings-overlay-enter-from .ai-settings-overlay-dialog,
.ai-settings-overlay-leave-to .ai-settings-overlay-dialog {
  transform: translate(var(--from-x), var(--from-y)) scale(0.28);
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .ai-settings-overlay-enter-active :deep(.ai-settings-overlay-backdrop),
  .ai-settings-overlay-leave-active :deep(.ai-settings-overlay-backdrop),
  .ai-settings-overlay-enter-active .ai-settings-overlay-dialog,
  .ai-settings-overlay-leave-active .ai-settings-overlay-dialog {
    transition: none;
  }
}
</style>
