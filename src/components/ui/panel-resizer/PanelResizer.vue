<script setup lang="ts">
import { onBeforeUnmount } from 'vue'
import { beginOverlayPointerLock, endOverlayPointerLock } from '@/lib/pointer/overlayPointerLock'

const emit = defineEmits<{
  pointerdown: [event: PointerEvent]
}>()

let isLocked = false

const releaseLock = () => {
  if (!isLocked) {
    return
  }
  isLocked = false
  endOverlayPointerLock()
  window.removeEventListener('pointerup', releaseLock)
  window.removeEventListener('pointercancel', releaseLock)
}

const onPointerDown = (event: PointerEvent) => {
  if (event.pointerType === 'touch') {
    event.preventDefault()
  }
  if (!isLocked) {
    isLocked = true
    beginOverlayPointerLock()
    window.addEventListener('pointerup', releaseLock)
    window.addEventListener('pointercancel', releaseLock)
  }
  try {
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  } catch {
    /* already captured or unsupported */
  }
  emit('pointerdown', event)
}

onBeforeUnmount(() => {
  releaseLock()
})
</script>

<template>
  <div
    role="separator"
    aria-orientation="vertical"
    data-id="panel-resizer"
    class="panel-resizer"
    @pointerdown="onPointerDown"
  />
</template>

<style scoped>
.panel-resizer {
  position: relative;
  z-index: 20;
  width: 1px;
  flex-shrink: 0;
  cursor: col-resize;
  background-color: var(--border);
  user-select: none;
  touch-action: none;
  -webkit-touch-callout: none;
}

/* 布局仍占 1px，两侧各延伸 3px 作为吸附热区，避免线条过细滑不到 */
.panel-resizer::before {
  content: '';
  position: absolute;
  inset-block: 0;
  left: 50%;
  width: 7px;
  transform: translateX(-50%);
  background-color: transparent;
}

/* 触摸热区加宽，不占用额外布局宽度 */
@media (pointer: coarse) {
  .panel-resizer::before {
    width: 32px;
  }
}

/* 悬停/按住时视觉加宽到 3px，不占用额外布局宽度。仅精细指针，避免触摸先出粗线才开始拖 */
.panel-resizer::after {
  content: '';
  position: absolute;
  inset-block: 0;
  left: 50%;
  width: 1px;
  transform: translateX(-50%);
  pointer-events: none;
  background-color: transparent;
}

@media (hover: hover) and (pointer: fine) {
  .panel-resizer::after {
    transition:
      width 0.12s ease,
      background-color 0.12s ease;
  }

  .panel-resizer:hover::after,
  .panel-resizer:active::after {
    width: 3px;
    background-color: var(--ring);
  }
}

@media (pointer: coarse) {
  .panel-resizer:active::after {
    background-color: var(--ring);
  }
}
</style>
