<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref } from 'vue'
import { SettingHint, SettingLabel, SettingValue } from '@/components/ui/setting-text'
import { BOOK_TEXT_DIR_KEY } from '@/reader-api/textDirection'

const props = defineProps<{
  label: string
  min: number
  max: number
  step: number
  disabled?: boolean
  defaultValue?: number
  defaultLabel?: string
  description?: string
}>()

const model = defineModel<number>({ required: true })

const bookTextDir = inject(BOOK_TEXT_DIR_KEY, null)
const sliderDir = computed(() => bookTextDir?.value)

const trackEl = ref<HTMLElement | null>(null)
const draggingPointerId = ref<number | null>(null)

const toRatio = (value: number) => {
  const span = props.max - props.min
  if (span <= 0) {
    return 0
  }
  return Math.min(1, Math.max(0, (value - props.min) / span))
}

const sliderP = computed(() => String(toRatio(model.value)))
const hasDefault = computed(() => Number.isFinite(props.defaultValue))
const defaultP = computed(() => {
  if (!Number.isFinite(props.defaultValue)) {
    return '0'
  }
  return String(toRatio(props.defaultValue as number))
})
const defaultOffset = computed(
  () => `calc(${defaultP.value} * (100% - var(--thumb-size)) + var(--thumb-size) / 2)`,
)
const thumbOffset = computed(
  () => `calc(${sliderP.value} * (100% - var(--thumb-size)))`,
)
const isAtDefault = computed(() => {
  if (!Number.isFinite(props.defaultValue)) {
    return false
  }
  return Math.abs(model.value - (props.defaultValue as number)) <= props.step / 2
})

const snapToStep = (value: number) => {
  const stepped = Math.round((value - props.min) / props.step) * props.step + props.min
  return Math.min(props.max, Math.max(props.min, Number(stepped.toFixed(6))))
}

const valueFromClientX = (clientX: number) => {
  const track = trackEl.value
  if (!track) {
    return model.value
  }
  const rect = track.getBoundingClientRect()
  if (rect.width <= 0) {
    return model.value
  }
  const isRtl = getComputedStyle(track).direction === 'rtl'
  const ratio = isRtl
    ? (rect.right - clientX) / rect.width
    : (clientX - rect.left) / rect.width
  return snapToStep(props.min + ratio * (props.max - props.min))
}

const applyFromClientX = (clientX: number) => {
  if (props.disabled) {
    return
  }
  model.value = valueFromClientX(clientX)
}

const onRailClick = (event: MouseEvent) => {
  if (props.disabled || draggingPointerId.value !== null) {
    return
  }
  applyFromClientX(event.clientX)
}

const onThumbPointerDown = (event: PointerEvent) => {
  if (props.disabled || event.button !== 0) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  draggingPointerId.value = event.pointerId
  event.currentTarget instanceof HTMLElement && event.currentTarget.setPointerCapture(event.pointerId)
  applyFromClientX(event.clientX)
}

const onThumbPointerMove = (event: PointerEvent) => {
  if (draggingPointerId.value !== event.pointerId) {
    return
  }
  applyFromClientX(event.clientX)
}

const endThumbDrag = (event: PointerEvent) => {
  if (draggingPointerId.value !== event.pointerId) {
    return
  }
  draggingPointerId.value = null
}

const restoreDefault = () => {
  if (props.disabled || !Number.isFinite(props.defaultValue)) {
    return
  }
  model.value = props.defaultValue as number
}

onBeforeUnmount(() => {
  draggingPointerId.value = null
})
</script>

<template>
  <div
    class="flex flex-col gap-1.5 px-3 py-2.5"
    :class="disabled ? 'opacity-50' : ''"
  >
    <div class="flex items-center justify-between">
      <SettingLabel>{{ label }}</SettingLabel>
      <SettingValue>{{ model }}</SettingValue>
    </div>
    <SettingHint v-if="description">{{ description }}</SettingHint>
    <div
      class="setting-slider-track relative py-1"
      :dir="sliderDir"
      :style="{ '--slider-p': sliderP }"
    >
      <div
        ref="trackEl"
        class="relative h-3.5"
        @click="onRailClick"
      >
        <span class="setting-slider-rail pointer-events-none absolute top-1/2 z-0 h-1 -translate-y-1/2 rounded-full" />
        <span class="setting-slider-fill pointer-events-none absolute top-1/2 z-0 h-1 -translate-y-1/2 rounded-full" />
        <span
          v-if="hasDefault"
          class="setting-slider-mark pointer-events-none absolute top-1/2 z-0 size-2 -translate-y-1/2 rounded-full bg-zinc-400 dark:bg-zinc-500"
          :style="{ '--mark-size': '8px', insetInlineStart: defaultOffset }"
        />
        <input
          class="setting-slider pointer-events-none absolute inset-0 z-0 w-full opacity-0"
          type="range"
          tabindex="-1"
          :min="min"
          :max="max"
          :step="step"
          :value="model"
          :disabled="disabled"
          :aria-hidden="true"
        >
        <button
          class="setting-slider-thumb absolute top-1/2 z-[1] -translate-y-1/2 touch-none"
          type="button"
          :disabled="disabled"
          :aria-label="label"
          :aria-valuemin="min"
          :aria-valuemax="max"
          :aria-valuenow="model"
          role="slider"
          :style="{ insetInlineStart: thumbOffset }"
          @click.stop
          @pointerdown="onThumbPointerDown"
          @pointermove="onThumbPointerMove"
          @pointerup="endThumbDrag"
          @pointercancel="endThumbDrag"
        />
        <button
          v-if="hasDefault && !isAtDefault"
          class="setting-slider-mark absolute top-1/2 z-[2] size-2.5 -translate-y-1/2 cursor-pointer bg-transparent"
          type="button"
          :disabled="disabled"
          :title="defaultLabel"
          :aria-label="defaultLabel"
          :style="{ '--mark-size': '10px', insetInlineStart: defaultOffset }"
          @pointerdown.stop
          @click.stop="restoreDefault"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.setting-slider-track {
  --thumb-size: 14px;
  --thumb-hit: 32px;
  --slider-fill: color-mix(in oklch, var(--primary) 46%, var(--border));
  --slider-rail: color-mix(in oklch, var(--muted-foreground) 18%, transparent);
  --slider-thumb: color-mix(in oklch, var(--primary) 55%, var(--muted-foreground));
  --slider-fill-stop: calc(
    var(--slider-p) * (100% - var(--thumb-size)) + var(--thumb-size) / 2
  );
}

.setting-slider-rail {
  left: 0;
  right: 0;
  background: var(--slider-rail);
}

.setting-slider-fill {
  left: 0;
  right: auto;
  width: var(--slider-fill-stop);
  background: var(--slider-fill);
}

.setting-slider-track[dir='rtl'] .setting-slider-fill {
  left: auto;
  right: 0;
  width: var(--slider-fill-stop);
}

.setting-slider-mark {
  margin-inline-start: calc(var(--mark-size) / -2);
}

.setting-slider-thumb {
  width: var(--thumb-hit);
  height: var(--thumb-hit);
  margin-inline-start: calc((var(--thumb-hit) - var(--thumb-size)) / -2);
}

.setting-slider-thumb::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  width: var(--thumb-size);
  height: var(--thumb-size);
  border-radius: 999px;
  background: var(--slider-thumb);
  transform: translate(-50%, -50%);
}

.setting-slider {
  -webkit-appearance: none;
  appearance: none;
  height: var(--thumb-size);
  margin: 0;
  background: transparent;
}

.setting-slider:disabled {
  cursor: not-allowed;
}
</style>
