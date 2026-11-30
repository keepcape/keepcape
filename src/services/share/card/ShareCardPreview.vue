<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ShareCard from './ShareCard.vue'
import { shareCardThemeIds } from './shareCardThemes'
import type { ShareCardTheme, ShareResultKind } from './types'

const props = defineProps<{
  active: boolean
  sourceText: string
  bookTitle?: string
  resultKind?: ShareResultKind | null
  resultText?: string
  comment?: string
  showQr?: boolean
  qrDataUrl?: string
  fontFamily: string
}>()

const theme = defineModel<ShareCardTheme>('theme', { required: true })

const emit = defineEmits<{
  dismiss: []
  settled: []
}>()

const frameWidth = ref(320)
const cardHeight = ref(1440)
const frameEl = ref<HTMLElement | null>(null)
const trackEl = ref<HTMLElement | null>(null)
const cardThemes = shareCardThemeIds
const swipeThreshold = 48
const resistanceRatio = 0.85
const trackSlide = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
let swipePointerId: number | null = null
let swipeStartX = 0
let swipeStartY = 0
let swipeAxis: 'unset' | 'horizontal' | 'vertical' = 'unset'
let swipeDragging = false
let applyingSwipeTheme = false
let slideToken = 0
let measureObserver: ResizeObserver | undefined

const scale = computed(() => Math.min(1, frameWidth.value / 1080))
const previewStyle = computed(() => ({
  width: '1080px',
  transform: `scale(${scale.value})`,
  transformOrigin: 'top left',
}))
const frameStyle = computed(() => ({
  height: `${Math.max(1, Math.ceil(cardHeight.value * scale.value))}px`,
  touchAction: 'pan-y',
}))
const themeIndex = computed(() => {
  const index = cardThemes.indexOf(theme.value)
  return index < 0 ? 0 : index
})
const trackShift = (index: number, offsetPx = 0) =>
  `translate3d(calc(${-index * (100 / cardThemes.length)}% + ${offsetPx}px), 0, 0)`
const trackStyle = computed(() => ({
  width: `${cardThemes.length * 100}%`,
  transform: trackShift(themeIndex.value, 0),
  transition: trackSlide,
}))

const cardProps = computed(() => ({
  sourceText: props.sourceText,
  bookTitle: props.bookTitle,
  resultKind: props.resultKind,
  resultText: props.resultText,
  comment: props.comment,
  showQr: props.showQr,
  qrDataUrl: props.qrDataUrl,
  fontFamily: props.fontFamily,
}))

const activePreviewCard = () => {
  const host = frameEl.value?.querySelector(`[data-share-theme="${theme.value}"]`)
  const card = host?.querySelector('.share-card')
  return card instanceof HTMLElement ? card : null
}

const observePreviewCards = () => {
  if (!measureObserver || !frameEl.value) {
    return
  }
  measureObserver.observe(frameEl.value)
  frameEl.value.querySelectorAll('.share-card').forEach((card) => {
    measureObserver?.observe(card)
  })
}

const measure = () => {
  if (frameEl.value) {
    frameWidth.value = frameEl.value.clientWidth
  }
  const card = activePreviewCard()
  if (card && card.scrollHeight > 0) {
    cardHeight.value = card.scrollHeight
  }
}

const emitSettled = () => {
  measure()
  emit('settled')
}

const resistedDrag = (dx: number) => {
  const atStart = themeIndex.value <= 0 && dx > 0
  const atEnd = themeIndex.value >= cardThemes.length - 1 && dx < 0
  if (!atStart && !atEnd) {
    return dx
  }
  return Math.sign(dx) * Math.max(0, Math.abs(dx) ** resistanceRatio - 1)
}

const settleTrackChange = (token: number) => {
  const track = trackEl.value
  if (!track) {
    emitSettled()
    return
  }
  let settled = false
  const finish = () => {
    track.removeEventListener('transitionend', onEnd)
    track.removeEventListener('transitioncancel', onEnd)
    if (settled || token !== slideToken) {
      return
    }
    settled = true
    emitSettled()
  }
  const onEnd = (event: TransitionEvent) => {
    if (event.propertyName !== 'transform' || event.target !== track) {
      return
    }
    finish()
  }
  track.addEventListener('transitionend', onEnd)
  track.addEventListener('transitioncancel', onEnd)
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (token !== slideToken) {
        return
      }
      const running = track.getAnimations().some((animation) => animation.playState === 'running')
      if (!running) {
        finish()
      }
    })
  })
}

const onSwipePointerDown = (event: PointerEvent) => {
  if (event.button !== 0) {
    return
  }
  swipeDragging = false
  swipePointerId = event.pointerId
  swipeStartX = event.clientX
  swipeStartY = event.clientY
  swipeAxis = 'unset'
}

const onSwipePointerMove = (event: PointerEvent) => {
  if (event.pointerId !== swipePointerId) {
    return
  }
  const dx = event.clientX - swipeStartX
  const dy = event.clientY - swipeStartY
  if (swipeAxis === 'unset') {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
      return
    }
    swipeAxis = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical'
  }
  if (swipeAxis !== 'horizontal') {
    return
  }
  const track = trackEl.value
  if (!track) {
    return
  }
  if (!swipeDragging) {
    swipeDragging = true
    slideToken += 1
    track.style.willChange = 'transform'
    track.style.transition = 'none'
    void track.offsetWidth
  }
  track.style.transform = trackShift(themeIndex.value, resistedDrag(dx))
  const current = event.currentTarget
  if (current instanceof HTMLElement && !current.hasPointerCapture(event.pointerId)) {
    current.setPointerCapture(event.pointerId)
  }
}

const finishSwipe = (event: PointerEvent, cancelled: boolean) => {
  if (event.pointerId !== swipePointerId) {
    return
  }
  const dx = event.clientX - swipeStartX
  const dy = event.clientY - swipeStartY
  const axis = swipeAxis
  swipePointerId = null
  swipeAxis = 'unset'
  swipeDragging = false
  const current = event.currentTarget
  if (current instanceof HTMLElement && current.hasPointerCapture(event.pointerId)) {
    current.releasePointerCapture(event.pointerId)
  }

  const track = trackEl.value
  if (axis !== 'horizontal' || !track) {
    if (!cancelled && Math.abs(dx) < 8 && Math.abs(dy) < 8) {
      emit('dismiss')
    }
    return
  }

  const shouldCommit =
    !cancelled &&
    Math.abs(dx) > Math.abs(dy) &&
    Math.abs(dx) >= swipeThreshold
  let nextIndex = themeIndex.value
  let nextTheme: ShareCardTheme | null = null
  if (shouldCommit && dx < 0 && nextIndex < cardThemes.length - 1) {
    nextIndex += 1
    nextTheme = cardThemes[nextIndex] ?? null
  } else if (shouldCommit && dx > 0 && nextIndex > 0) {
    nextIndex -= 1
    nextTheme = cardThemes[nextIndex] ?? null
  }

  const token = ++slideToken
  track.style.transition = 'none'
  void track.offsetWidth
  track.style.transition = trackSlide
  track.style.transform = trackShift(nextIndex, 0)

  let settled = false
  const commitSlide = () => {
    track.removeEventListener('transitionend', onEnd)
    track.removeEventListener('transitioncancel', onEnd)
    if (settled || token !== slideToken) {
      return
    }
    settled = true
    track.style.willChange = ''
    if (!nextTheme) {
      return
    }
    applyingSwipeTheme = true
    theme.value = nextTheme
    void nextTick(() => {
      applyingSwipeTheme = false
      if (token !== slideToken) {
        return
      }
      emitSettled()
    })
  }
  const onEnd = (endEvent: TransitionEvent) => {
    if (endEvent.propertyName !== 'transform' || endEvent.target !== track) {
      return
    }
    commitSlide()
  }
  track.addEventListener('transitionend', onEnd)
  track.addEventListener('transitioncancel', onEnd)
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (settled || token !== slideToken) {
        return
      }
      const running = track.getAnimations().some((animation) => animation.playState === 'running')
      if (!running) {
        commitSlide()
      }
    })
  })
}

const onSwipePointerUp = (event: PointerEvent) => {
  finishSwipe(event, false)
}

const onSwipePointerCancel = (event: PointerEvent) => {
  finishSwipe(event, true)
}

onMounted(() => {
  measure()
  measureObserver = new ResizeObserver(() => measure())
  observePreviewCards()
})

onBeforeUnmount(() => {
  measureObserver?.disconnect()
})

watch(
  () => [
    props.sourceText,
    props.bookTitle,
    props.resultKind,
    props.resultText,
    props.comment,
    props.showQr,
    props.qrDataUrl,
    props.fontFamily,
  ],
  async () => {
    await nextTick()
    measure()
  },
)

watch(theme, () => {
  if (applyingSwipeTheme) {
    return
  }
  settleTrackChange(++slideToken)
})

watch(
  () => props.active,
  async (visible) => {
    if (!visible) {
      return
    }
    await nextTick()
    measure()
    observePreviewCards()
  },
)
</script>

<template>
  <div
    ref="frameEl"
    class="my-auto w-full min-w-0 max-w-[420px] select-none"
  >
    <div
      class="relative w-full overflow-hidden"
      :style="frameStyle"
      @pointerdown="onSwipePointerDown"
      @pointermove="onSwipePointerMove"
      @pointerup="onSwipePointerUp"
      @pointercancel="onSwipePointerCancel"
      @dragstart.prevent
    >
      <div
        ref="trackEl"
        class="absolute inset-y-0 left-0 flex"
        :style="trackStyle"
      >
        <div
          v-for="item in cardThemes"
          :key="item"
          class="relative h-full shrink-0 overflow-hidden"
          :style="{ width: `${100 / cardThemes.length}%` }"
          :data-share-theme="item"
        >
          <div
            class="absolute top-0 left-0"
            :style="previewStyle"
          >
            <ShareCard v-bind="cardProps" :theme="item" />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
