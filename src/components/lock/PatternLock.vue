<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import {
  PATTERN_LOCK_SIZE,
  collectPatternHits,
  hitPatternIndex,
  patternLockPoints,
  type PatternLockCoord,
} from './patternLockGeometry'

const props = defineProps<{
  error?: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{
  complete: [dots: number[]]
}>()

const root = ref<HTMLElement | null>(null)
const selected = ref<number[]>([])
const drawing = ref(false)
const cursor = ref<PatternLockCoord | null>(null)
const lastLocal = ref<PatternLockCoord | null>(null)
const pressedIndex = ref<number | null>(null)
const prefersReducedMotion = ref(false)

const points = patternLockPoints()

const polyline = computed(() => {
  const dots = selected.value
    .map((index) => points[index])
    .filter((point): point is (typeof points)[number] => Boolean(point))
  if (cursor.value && dots.length) {
    return [...dots, cursor.value]
  }
  return dots
})

const polylinePoints = computed(() => polyline.value.map((point) => `${point.x},${point.y}`).join(' '))

const toLocal = (event: PointerEvent) => {
  const rect = root.value?.getBoundingClientRect()
  if (!rect) {
    return { x: 0, y: 0 }
  }
  return {
    x: ((event.clientX - rect.left) / rect.width) * PATTERN_LOCK_SIZE,
    y: ((event.clientY - rect.top) / rect.height) * PATTERN_LOCK_SIZE,
  }
}

const canVibrate = () => {
  if (prefersReducedMotion.value || typeof navigator.vibrate !== 'function') {
    return false
  }
  const activation = navigator.userActivation
  if (!activation) {
    return true
  }
  return activation.hasBeenActive
}

const vibrateForDot = () => {
  if (!canVibrate()) {
    return
  }
  navigator.vibrate(10)
}

const applyHits = (local: PatternLockCoord) => {
  const next = collectPatternHits(points, lastLocal.value, local, selected.value)
  if (next.length > selected.value.length) {
    vibrateForDot()
  }
  selected.value = next
  pressedIndex.value = hitPatternIndex(points, local.x, local.y) ?? null
  lastLocal.value = local
  cursor.value = local
}

const finish = () => {
  if (!drawing.value) {
    return
  }
  drawing.value = false
  cursor.value = null
  lastLocal.value = null
  pressedIndex.value = null
  emit('complete', selected.value)
}

const onPointerDown = (event: PointerEvent) => {
  if (props.disabled) {
    return
  }
  event.preventDefault()
  root.value?.setPointerCapture(event.pointerId)
  selected.value = []
  drawing.value = true
  lastLocal.value = null
  applyHits(toLocal(event))
}

const onPointerMove = (event: PointerEvent) => {
  if (!drawing.value) {
    return
  }
  applyHits(toLocal(event))
}

const onPointerUp = (event: PointerEvent) => {
  if (root.value?.hasPointerCapture(event.pointerId)) {
    root.value.releasePointerCapture(event.pointerId)
  }
  finish()
}

const reset = () => {
  selected.value = []
  drawing.value = false
  cursor.value = null
  lastLocal.value = null
  pressedIndex.value = null
}

const syncReducedMotion = () => {
  prefersReducedMotion.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

let motionQuery: MediaQueryList | null = null

onMounted(() => {
  motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
  syncReducedMotion()
  motionQuery.addEventListener('change', syncReducedMotion)
})

onBeforeUnmount(() => {
  motionQuery?.removeEventListener('change', syncReducedMotion)
})

defineExpose({ reset })
</script>

<template>
  <div
    ref="root"
    class="pattern-lock relative mx-auto aspect-square w-full max-w-[280px] touch-none select-none"
    :class="{
      'is-error': error,
      'is-reduced-motion': prefersReducedMotion,
      'is-disabled': disabled,
    }"
    data-id="pattern-lock"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
  >
    <svg class="h-full w-full" viewBox="0 0 300 300" aria-hidden="true">
      <polyline
        v-if="polylinePoints"
        class="pattern-lock-trail"
        fill="none"
        stroke-linecap="round"
        stroke-linejoin="round"
        :points="polylinePoints"
      />
      <g
        v-for="point in points"
        :key="point.index"
        class="pattern-lock-dot"
        :class="{
          'is-selected': selected.includes(point.index),
          'is-pressed': pressedIndex === point.index,
        }"
        :style="{ transformOrigin: `${point.x}px ${point.y}px` }"
      >
        <circle
          class="pattern-lock-ring"
          :cx="point.x"
          :cy="point.y"
          r="16"
        />
        <circle
          class="pattern-lock-core"
          :cx="point.x"
          :cy="point.y"
          :r="selected.includes(point.index) ? 6 : 4"
        />
      </g>
    </svg>
  </div>
</template>

<style scoped>
.pattern-lock.is-disabled {
  opacity: 0.55;
  pointer-events: none;
}

.pattern-lock-trail {
  stroke: var(--brand-primary);
  stroke-width: 3.5;
}

.pattern-lock-ring {
  fill: var(--card);
  stroke: color-mix(in oklch, var(--muted-foreground) 40%, transparent);
  stroke-width: 1.5;
}

.pattern-lock-core {
  fill: color-mix(in oklch, var(--muted-foreground) 50%, transparent);
}

.pattern-lock-dot.is-selected .pattern-lock-ring {
  stroke: var(--brand-primary);
}

.pattern-lock-dot.is-selected .pattern-lock-core {
  fill: var(--brand-primary);
}

.pattern-lock-dot {
  transform-box: view-box;
  transition: transform 140ms ease;
}

.pattern-lock-dot.is-pressed {
  transform: scale(1.18);
}

.pattern-lock.is-error {
  animation: pattern-lock-shake 420ms ease;
}

.pattern-lock.is-error .pattern-lock-trail,
.pattern-lock.is-error .pattern-lock-dot.is-selected .pattern-lock-ring {
  stroke: var(--destructive);
}

.pattern-lock.is-error .pattern-lock-dot.is-selected .pattern-lock-core {
  fill: var(--destructive);
}

.pattern-lock.is-reduced-motion .pattern-lock-dot {
  transition: none;
}

.pattern-lock.is-reduced-motion .pattern-lock-dot.is-pressed {
  transform: none;
}

.pattern-lock.is-reduced-motion.is-error {
  animation: none;
}

@keyframes pattern-lock-shake {
  0%,
  100% {
    transform: translateX(0);
  }
  25% {
    transform: translateX(-5px);
  }
  75% {
    transform: translateX(5px);
  }
}
</style>
