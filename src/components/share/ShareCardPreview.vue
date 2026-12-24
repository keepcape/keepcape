<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Swiper as SwiperInstance } from 'swiper'
import { Swiper, SwiperSlide } from 'swiper/vue'
import 'swiper/css'
import { useLocale } from '@/i18n'
import { resolveUiTextDirection } from '@/reader-api/textDirection'
import ShareCard from './ShareCard.vue'
import { shareCardThemeIds } from '@/services/share/card/shareCardThemes'
import type { ShareCardTheme, ShareResultKind } from '@/services/share/card/types'

const props = defineProps<{
  active: boolean
  sourceText: string
  bookTitle?: string
  resultKind?: ShareResultKind | null
  resultText?: string
  comment?: string
  imageUrl?: string
  showQr?: boolean
  qrDataUrl?: string
  fontFamily: string
}>()

const theme = defineModel<ShareCardTheme>('theme', { required: true })

const emit = defineEmits<{
  dismiss: []
  settled: []
  layout: []
}>()

const { language } = useLocale()
const pageDir = computed(() => {
  void language.value
  return resolveUiTextDirection()
})
const frameWidth = ref(0)
const frameEl = ref<HTMLElement | null>(null)
const swiperInstance = ref<SwiperInstance | null>(null)
const cardThemes = shareCardThemeIds
let measureObserver: ResizeObserver | undefined
let previewMoved = false

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches
const slideSpeed = prefersReducedMotion() ? 0 : 300

const themeIndex = computed(() => {
  const index = cardThemes.indexOf(theme.value)
  return index < 0 ? 0 : index
})

const cardProps = computed(() => ({
  sourceText: props.sourceText,
  bookTitle: props.bookTitle,
  resultKind: props.resultKind,
  resultText: props.resultText,
  comment: props.comment,
  imageUrl: props.imageUrl,
  showQr: props.showQr,
  qrDataUrl: props.qrDataUrl,
  fontFamily: props.fontFamily,
}))

const layoutWidth = () => frameEl.value?.clientWidth ?? 0

defineExpose({ layoutWidth })

const liveSwiper = () => {
  const swiper = swiperInstance.value
  if (!swiper || swiper.destroyed) {
    return null
  }
  return swiper
}

const updateCardHeight = () => {
  liveSwiper()?.updateAutoHeight()
}

const measureWidth = () => {
  const nextWidth = layoutWidth()
  if (nextWidth <= 0 || nextWidth === frameWidth.value) {
    return
  }
  frameWidth.value = nextWidth
  emit('layout')
  const swiper = liveSwiper()
  if (!swiper || swiper.activeIndex === themeIndex.value) {
    return
  }
  swiper.update()
  slideToTheme(0)
}

const observePreviewCards = () => {
  if (!measureObserver || !frameEl.value) {
    return
  }
  measureObserver.disconnect()
  measureObserver.observe(frameEl.value)
  frameEl.value.querySelectorAll('.share-card').forEach((card) => {
    measureObserver?.observe(card)
  })
}

const slideToTheme = (speed: number) => {
  const swiper = liveSwiper()
  if (!swiper?.width) {
    return
  }
  const index = themeIndex.value
  if (swiper.activeIndex === index) {
    return
  }
  swiper.slideTo(index, speed)
}

const syncSwiper = (speed: number) => {
  const swiper = liveSwiper()
  if (!swiper) {
    return
  }
  swiper.update()
  slideToTheme(speed)
  updateCardHeight()
  measureWidth()
  observePreviewCards()
}

const onSwiper = (swiper: SwiperInstance) => {
  swiperInstance.value = swiper
  swiper.changeLanguageDirection(pageDir.value)
  void nextTick(() => {
    if (swiperInstance.value !== swiper || swiper.destroyed) {
      return
    }
    syncSwiper(0)
  })
}

const onSlideChange = (swiper: SwiperInstance) => {
  if (!swiper.width) {
    return
  }
  const next = cardThemes[swiper.activeIndex]
  if (!next || next === theme.value) {
    return
  }
  theme.value = next
}

const onSlideChangeTransitionEnd = (swiper: SwiperInstance) => {
  if (!swiper.width) {
    return
  }
  updateCardHeight()
  emit('settled')
}

const onTouchStart = () => {
  previewMoved = false
}

const onPreviewMove = () => {
  previewMoved = true
}

const onPreviewClick = (
  _swiper: SwiperInstance,
  event: MouseEvent | TouchEvent | PointerEvent,
) => {
  if (previewMoved || ('button' in event && event.button !== 0)) {
    return
  }
  emit('dismiss')
}

onMounted(() => {
  measureObserver = new ResizeObserver((entries) => {
    let cardChanged = false
    for (const entry of entries) {
      if (entry.target === frameEl.value) {
        measureWidth()
      } else {
        cardChanged = true
      }
    }
    if (cardChanged) {
      updateCardHeight()
    }
  })
  observePreviewCards()
  void nextTick(() => {
    syncSwiper(0)
  })
})

onBeforeUnmount(() => {
  measureObserver?.disconnect()
  swiperInstance.value = null
})

watch(pageDir, () => {
  liveSwiper()?.changeLanguageDirection(pageDir.value)
})

watch(theme, () => {
  slideToTheme(slideSpeed)
})

watch(
  () => [
    props.sourceText,
    props.bookTitle,
    props.resultKind,
    props.resultText,
    props.comment,
    props.imageUrl,
    props.showQr,
    props.qrDataUrl,
    props.fontFamily,
  ],
  async () => {
    await nextTick()
    updateCardHeight()
    observePreviewCards()
  },
)

watch(
  () => props.active,
  async (visible) => {
    if (!visible) {
      return
    }
    await nextTick()
    syncSwiper(0)
  },
)
</script>

<template>
  <div
    ref="frameEl"
    class="my-auto w-full min-w-0 max-w-[420px] select-none"
  >
    <swiper
      :key="pageDir"
      class="share-card-swiper"
      :dir="pageDir"
      :initial-slide="themeIndex"
      :slides-per-view="1"
      :auto-height="true"
      :speed="slideSpeed"
      :threshold="12"
      :resistance-ratio="0.85"
      :observer="true"
      :observe-parents="true"
      @swiper="onSwiper"
      @slide-change="onSlideChange"
      @slide-change-transition-end="onSlideChangeTransitionEnd"
      @touch-start="onTouchStart"
      @slider-first-move="onPreviewMove"
      @touch-move-opposite="onPreviewMove"
      @click="onPreviewClick"
      @dragstart.prevent
    >
      <swiper-slide
        v-for="item in cardThemes"
        :key="item"
        class="share-card-slide"
        :data-share-theme="item"
      >
        <ShareCard v-bind="cardProps" :theme="item" />
      </swiper-slide>
    </swiper>
  </div>
</template>

<style scoped>
.share-card-swiper {
  width: 100%;
  touch-action: pan-y;
}

.share-card-slide {
  height: auto;
  container-type: inline-size;
}
</style>
