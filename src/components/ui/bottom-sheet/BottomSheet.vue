<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { resolveOverlayRoot } from '@/composables'
import { useBottomSheetDrag } from './useBottomSheetDrag'

const OVERLAY_MOUNT_SELECTORS = ['[data-id="app-shell"]', '[data-id="bookshelf-page"]'] as const

const resolveOverlayMount = (preferred?: string, inline?: boolean) => {
  if (inline) {
    return { target: '', isFixed: false, inline: true }
  }
  if (typeof document === 'undefined') {
    return { target: resolveOverlayRoot(), isFixed: true, inline: false }
  }
  if (preferred && document.querySelector(preferred)) {
    return { target: preferred, isFixed: false, inline: false }
  }
  for (const selector of OVERLAY_MOUNT_SELECTORS) {
    if (document.querySelector(selector)) {
      return { target: selector, isFixed: false, inline: false }
    }
  }
  return { target: resolveOverlayRoot(), isFixed: true, inline: false }
}

const props = withDefaults(
  defineProps<{
    maxHeight?: string
    fill?: boolean
    overlayClass?: string
    overlayId?: string
    backdropId?: string
    panelId?: string
    panelClass?: string
    backdropAriaLabel?: string
    teleportTo?: string
    visible?: boolean
    inline?: boolean
    bottomOffset?: string
    hideHandle?: boolean
  }>(),
  {
    maxHeight: '70%',
    fill: false,
    overlayClass: 'z-40',
    panelClass: 'bg-popover text-popover-foreground',
    visible: true,
    inline: false,
    bottomOffset: '0px',
    hideHandle: false,
  },
)

const overlayMount = ref(resolveOverlayMount(props.teleportTo, props.inline))

const emit = defineEmits<{
  close: []
  entered: []
}>()

const panelRef = ref<HTMLElement | null>(null)
const handleRef = ref<HTMLElement | null>(null)
const headerRef = ref<HTMLElement | null>(null)
const scrollContentRef = ref<HTMLElement | null>(null)

const {
  isDragging,
  isClosing,
  handlePath,
  panelStyle,
  onPointerDown,
  onPointerUp,
  onMouseDown,
  onClickCapture,
  onTransitionEnd,
} = useBottomSheetDrag({
  panelRef,
  handleRef,
  headerRef,
  scrollContentRef,
  onClose: () => emit('close'),
})

const mergedPanelStyle = computed(() => ({
  maxHeight: props.maxHeight,
  bottom: props.bottomOffset,
  ...(props.fill ? { height: props.maxHeight } : {}),
  ...panelStyle.value,
}))

const hasEntered = ref(false)

const markEntered = () => {
  if (hasEntered.value) {
    return
  }
  hasEntered.value = true
  emit('entered')
}

onMounted(() => {
  overlayMount.value = resolveOverlayMount(props.teleportTo, props.inline)
  window.setTimeout(markEntered, 320)
})

const onBackdropClick = () => {
  if (isClosing.value) {
    return
  }
  emit('close')
}
</script>

<template>
  <Teleport
    v-if="!overlayMount.inline"
    :to="overlayMount.target"
  >
    <div
      v-show="visible"
      class="inset-0"
      :class="[overlayClass, overlayMount.isFixed ? 'fixed' : 'absolute']"
      :data-id="overlayId"
    >
      <button
        class="pointer-events-auto absolute inset-0 bg-black/40"
        type="button"
        :data-id="backdropId"
        :aria-label="backdropAriaLabel"
        :style="{ bottom: bottomOffset }"
        @click="onBackdropClick"
      />
      <div
        ref="panelRef"
        class="bottom-sheet-panel pointer-events-auto absolute inset-x-0 z-10 flex min-h-0 flex-col overflow-hidden rounded-t-2xl border-t shadow-[0_-8px_24px_rgba(0,0,0,0.12)] pb-safe-b"
        :class="[panelClass, hasEntered ? 'is-entered' : '', isDragging || isClosing ? 'is-dragging' : '']"
        :style="mergedPanelStyle"
        :data-id="panelId"
        @touchstart="onPointerDown"
        @touchend="onPointerUp"
        @touchcancel="onPointerUp"
        @mousedown="onMouseDown"
        @click.capture="onClickCapture"
        @animationend="markEntered"
        @transitionend="onTransitionEnd"
        @click.stop
      >
        <div
          v-if="!hideHandle"
          ref="handleRef"
          class="flex shrink-0 cursor-grab items-center justify-center pt-2 select-none [touch-action:none] active:cursor-grabbing"
          data-id="bottom-sheet-handle"
        >
          <svg
            class="block text-muted-foreground/40"
            viewBox="0 0 40 16"
            width="40"
            height="16"
            aria-hidden="true"
          >
            <path
              fill="none"
              stroke="currentColor"
              stroke-width="3"
              stroke-linecap="round"
              stroke-linejoin="round"
              :d="handlePath"
            />
          </svg>
        </div>
        <div
          v-if="$slots.header"
          ref="headerRef"
          class="shrink-0 [touch-action:none]"
        >
          <slot name="header" />
        </div>
        <div
          ref="scrollContentRef"
          class="min-h-0 flex-1 pb-3"
          :class="fill ? 'flex flex-col overflow-hidden' : 'overflow-y-auto overscroll-contain'"
        >
          <slot />
        </div>
      </div>
    </div>
  </Teleport>
  <div
    v-else
    v-show="visible"
    class="absolute inset-0"
    :class="overlayClass"
    :data-id="overlayId"
  >
    <button
      class="pointer-events-auto absolute inset-0 bg-black/40"
      type="button"
      :data-id="backdropId"
      :aria-label="backdropAriaLabel"
      :style="{ bottom: bottomOffset }"
      @click="onBackdropClick"
    />
    <div
      ref="panelRef"
      class="bottom-sheet-panel pointer-events-auto absolute inset-x-0 z-10 flex min-h-0 flex-col overflow-hidden rounded-t-2xl border-t shadow-[0_-8px_24px_rgba(0,0,0,0.12)] pb-safe-b"
      :class="[panelClass, hasEntered ? 'is-entered' : '', isDragging || isClosing ? 'is-dragging' : '']"
      :style="mergedPanelStyle"
      :data-id="panelId"
      @touchstart="onPointerDown"
      @touchend="onPointerUp"
      @touchcancel="onPointerUp"
      @mousedown="onMouseDown"
      @click.capture="onClickCapture"
      @animationend="markEntered"
      @transitionend="onTransitionEnd"
      @click.stop
    >
      <div
        v-if="!hideHandle"
        ref="handleRef"
        class="flex shrink-0 cursor-grab items-center justify-center pt-2 select-none [touch-action:none] active:cursor-grabbing"
        data-id="bottom-sheet-handle"
      >
        <svg
          class="block text-muted-foreground/40"
          viewBox="0 0 40 16"
          width="40"
          height="16"
          aria-hidden="true"
        >
          <path
            fill="none"
            stroke="currentColor"
            stroke-width="3"
            stroke-linecap="round"
            stroke-linejoin="round"
            :d="handlePath"
          />
        </svg>
      </div>
      <div
        v-if="$slots.header"
        ref="headerRef"
        class="shrink-0 [touch-action:none]"
      >
        <slot name="header" />
      </div>
      <div
        ref="scrollContentRef"
        class="min-h-0 flex-1 pb-3"
        :class="fill ? 'flex flex-col overflow-hidden' : 'overflow-y-auto overscroll-contain'"
      >
        <slot />
      </div>
    </div>
  </div>
</template>

<style scoped>
.bottom-sheet-panel {
  animation: bottom-sheet-up 0.28s cubic-bezier(0.4, 0, 0.2, 1);
  touch-action: pan-x pan-y;
  -webkit-backface-visibility: hidden;
  backface-visibility: hidden;
}

.bottom-sheet-panel.is-entered,
.bottom-sheet-panel.is-dragging {
  animation: none;
}

/* Keep the compositing layer after enter so the first drag does not promote it. */
.bottom-sheet-panel.is-entered {
  transform: translate3d(0, 0, 0);
}

.bottom-sheet-panel :deep(.vue-recycle-scroller__item-view) {
  will-change: auto;
  -webkit-backface-visibility: hidden;
  backface-visibility: hidden;
}

.bottom-sheet-panel.is-dragging {
  touch-action: none;
}

.bottom-sheet-panel.is-dragging :deep(.backdrop-blur-sm) {
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

@keyframes bottom-sheet-up {
  from {
    transform: translateY(100%);
  }
}
</style>
