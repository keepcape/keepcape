<script setup lang="ts">
import { cn } from '@/lib/utils'
import AppOverlay from './AppOverlay.vue'

const props = withDefaults(
  defineProps<{
    open?: boolean
    inline?: boolean
    overlayId?: string
    overlayClass?: string
    panelClass?: string
    panelId?: string
    closeOnBackdrop?: boolean
  }>(),
  {
    open: true,
    closeOnBackdrop: true,
  },
)

const emit = defineEmits<{
  close: []
}>()
</script>

<template>
  <AppOverlay
    :open="open"
    :inline="inline"
    :overlay-id="overlayId"
    :overlay-class="overlayClass"
    backdrop-class="pop-backdrop bg-black/40"
    content-class="items-center justify-center"
    :close-on-backdrop="closeOnBackdrop"
    animated
    @close="emit('close')"
  >
    <div
      :data-id="panelId"
      :class="
        cn(
          'pop-scale pop-origin-center relative max-h-full min-h-0 w-[min(400px,100%)] overflow-auto rounded-xl border bg-popover p-5 text-popover-foreground shadow-lg',
          props.panelClass,
        )
      "
      @pointerdown.stop
      @click.stop
    >
      <slot />
    </div>
  </AppOverlay>
</template>
