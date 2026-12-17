<script setup lang="ts">
import type { Reader } from '@foxycape/core/kernal'
import type { IMarker } from '@/services/mark/IMarker'
import type { Mark } from '@/services/mark/Mark'
import type { Swiper as SwiperInstance } from 'swiper'
import { Swiper, SwiperSlide } from 'swiper/vue'
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { isTouchUi } from '@/composables'
import type { AiDraft } from '@/ai/chat'
import { useLocale } from '@/i18n'
import { BOOK_LAYOUT_DIR_KEY } from '../textDirection'
import type { AnnotationShareRequest } from './annotationShare'
import type { ITranslateMarker } from '@/services/translator/ITranslateMarker'
import type { AiTranslatorContextDeps } from '@/services/translator'
import ExplainListPanel from './ExplainListPanel.vue'
import LookupListPanel from './LookupListPanel.vue'
import MarkListPanel from './MarkListPanel.vue'
// import NoteListPanel from './NoteListPanel.vue'
import PanelPinButtons from './PanelPinButtons.vue'
import TranslateListPanel from './TranslateListPanel.vue'
import 'swiper/css'

type MarksTab = 'notes' | 'highlights' | 'translates' | 'explains' | 'lookups'

const props = defineProps<{
  translatorDeps: AiTranslatorContextDeps
  reader: Reader | null
  marker?: IMarker | null
  translateMarker?: ITranslateMarker | null
  tab?: MarksTab
  tabRevision?: number
  fixed?: boolean
  showPin?: boolean
}>()

const emit = defineEmits<{
  close: []
  navigated: []
  toggleFixed: []
  openNotes: [mark: Mark, mode: 'add' | 'list' | 'edit']
  share: [request: AnnotationShareRequest]
  askAi: [draft: AiDraft]
  'update:tab': [tab: MarksTab]
}>()

const { t } = useLocale()
const bookTextDir = inject(BOOK_LAYOUT_DIR_KEY, computed(() => 'ltr' as const))
const tabSlideMs = 300

const canSwipeTabs = isTouchUi()
const currentTab = ref<MarksTab>(props.tab ?? 'highlights')
const tabStripEl = ref<HTMLElement | null>(null)
const tabTrackEl = ref<HTMLElement | null>(null)
const swiperInstance = ref<SwiperInstance | null>(null)
const indicator = ref({ x: 0, width: 0, ready: false, animate: false })
let indicatorAnimate = true
let indicatorPlaceToken = 0

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

const tabs = computed(() => [
  {
    id: 'highlights' as const,
    label: t('reader.marksTabHighlights', 'Highlights'),
  },
  // {
  //   id: 'notes' as const,
  //   label: t('reader.marksTabNotes', 'Notes'),
  // },
  {
    id: 'translates' as const,
    label: t('reader.marksTabTranslate', 'Translate'),
  },
  {
    id: 'explains' as const,
    label: t('reader.marksTabExplain', 'Explain'),
  },
  {
    id: 'lookups' as const,
    label: t('reader.marksTabLookup', 'Look up'),
  },
])

const tabIndex = (tab: MarksTab) => tabs.value.findIndex((item) => item.id === tab)

const initialSlide = Math.max(0, tabIndex(currentTab.value))

const slideToTab = (tab: MarksTab, speed?: number) => {
  const index = tabIndex(tab)
  const swiper = swiperInstance.value
  if (index < 0 || !swiper || swiper.activeIndex === index) {
    return
  }
  swiper.slideTo(index, speed)
}

const selectTab = (tab: MarksTab) => {
  if (currentTab.value !== tab) {
    currentTab.value = tab
    emit('update:tab', tab)
  }
  slideToTab(tab)
}

const onSwiper = (swiper: SwiperInstance) => {
  swiperInstance.value = swiper
  const index = tabIndex(currentTab.value)
  if (index >= 0 && swiper.activeIndex !== index) {
    indicatorAnimate = false
  }
  slideToTab(currentTab.value, 0)
}

const onSlideChange = (swiper: SwiperInstance) => {
  const tab = tabs.value[swiper.activeIndex]
  if (!tab || tab.id === currentTab.value) {
    return
  }
  currentTab.value = tab.id
  emit('update:tab', tab.id)
}

const placeIndicator = async (animate: boolean) => {
  const active = tabTrackEl.value?.querySelector<HTMLElement>(`[data-tab="${currentTab.value}"]`)
  if (!active) {
    return
  }
  const x = active.offsetLeft
  const width = active.offsetWidth
  if (width <= 0) {
    return
  }
  const shouldAnimate = animate && indicator.value.ready && !prefersReducedMotion()
  if (
    indicator.value.ready
    && indicator.value.x === x
    && indicator.value.width === width
    && (shouldAnimate || indicator.value.animate || prefersReducedMotion())
  ) {
    return
  }
  const token = ++indicatorPlaceToken
  if (shouldAnimate && !indicator.value.animate) {
    indicator.value = { ...indicator.value, animate: true }
    await nextTick()
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve())
    })
    if (token !== indicatorPlaceToken) {
      return
    }
  }
  indicator.value = { x, width, ready: true, animate: shouldAnimate }
  if (shouldAnimate || prefersReducedMotion()) {
    return
  }
  requestAnimationFrame(() => {
    if (token !== indicatorPlaceToken || prefersReducedMotion() || indicator.value.animate) {
      return
    }
    indicator.value = { ...indicator.value, animate: true }
  })
}

watch(
  () => [props.tab, props.tabRevision] as const,
  ([tab]) => {
    if (!tab) {
      return
    }
    if (currentTab.value !== tab) {
      indicatorAnimate = false
      currentTab.value = tab
    }
    slideToTab(tab, 0)
  },
)

watch(currentTab, (tab) => {
  const animate = indicatorAnimate
  indicatorAnimate = true
  void nextTick(() => {
    void placeIndicator(animate)
    const el = tabTrackEl.value?.querySelector<HTMLElement>(`[data-tab="${tab}"]`)
    el?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  })
})

const tabClass = (tab: MarksTab) => {
  if (currentTab.value !== tab) {
    return 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
  }
  return indicator.value.ready
    ? 'text-secondary-foreground'
    : 'bg-secondary text-secondary-foreground'
}

const onTabStripWheel = (evt: WheelEvent) => {
  const el = tabStripEl.value
  if (!el || el.scrollWidth <= el.clientWidth + 1) {
    return
  }
  if (Math.abs(evt.deltaY) <= Math.abs(evt.deltaX)) {
    return
  }
  evt.preventDefault()
  el.scrollLeft += evt.deltaY
}

const clipPx = 1
const canScrollLeft = ref(false)
const canScrollRight = ref(false)
let tabStripObserver: ResizeObserver | undefined

const tabButtons = () => [...(tabStripEl.value?.querySelectorAll<HTMLElement>('[data-tab]') ?? [])]

const updateTabOverflow = () => {
  const el = tabStripEl.value
  const buttons = tabButtons()
  if (!el || buttons.length === 0) {
    canScrollLeft.value = false
    canScrollRight.value = false
    return
  }
  const strip = el.getBoundingClientRect()
  const first = buttons[0].getBoundingClientRect()
  const last = buttons[buttons.length - 1].getBoundingClientRect()
  canScrollLeft.value = first.left < strip.left - clipPx
  canScrollRight.value = last.right > strip.right + clipPx
}

const revealTabAtEdge = (edge: 'left' | 'right') => {
  const el = tabStripEl.value
  if (!el) {
    return
  }
  const strip = el.getBoundingClientRect()
  const buttons = tabButtons()
  const target = edge === 'right'
    ? buttons.find((button) => button.getBoundingClientRect().right > strip.right + clipPx)
    : [...buttons].reverse().find((button) => button.getBoundingClientRect().left < strip.left - clipPx)
  target?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' })
}

const onTabStripScroll = () => {
  updateTabOverflow()
}

const syncTabStripObserver = () => {
  tabStripObserver?.disconnect()
  const el = tabStripEl.value
  if (!el || !tabStripObserver) {
    return
  }
  tabStripObserver.observe(el)
  if (tabTrackEl.value) {
    tabStripObserver.observe(tabTrackEl.value)
  }
  for (const button of tabButtons()) {
    tabStripObserver.observe(button)
  }
}

onMounted(() => {
  const el = tabStripEl.value
  if (!el) {
    return
  }
  updateTabOverflow()
  void placeIndicator(false)
  el.addEventListener('scroll', onTabStripScroll, { passive: true })
  tabStripObserver = new ResizeObserver(() => {
    updateTabOverflow()
    void placeIndicator(false)
  })
  syncTabStripObserver()
})

onBeforeUnmount(() => {
  tabStripEl.value?.removeEventListener('scroll', onTabStripScroll)
  tabStripObserver?.disconnect()
})

watch(tabs, () => {
  void nextTick(() => {
    updateTabOverflow()
    syncTabStripObserver()
    void placeIndicator(false)
  })
})
</script>

<template>
  <aside class="flex h-full min-h-0 flex-col overflow-hidden bg-card">
    <header class="flex h-10 shrink-0 items-center border-b px-2">
      <div class="relative h-full min-w-0 flex-1">
        <div
          ref="tabStripEl"
          class="marks-panel__tabs h-full w-full min-w-0 overflow-x-auto text-sm"
          role="tablist"
          @wheel="onTabStripWheel"
        >
          <div
            ref="tabTrackEl"
            class="relative flex h-full w-max min-w-full items-center gap-1 px-2"
          >
            <span
              v-show="indicator.ready"
              class="marks-panel__tab-indicator pointer-events-none absolute top-1/2 left-0 z-0 h-7 rounded-md bg-secondary"
              :class="{ 'marks-panel__tab-indicator--animate': indicator.animate }"
              :style="{
                width: `${indicator.width}px`,
                transform: `translate(${indicator.x}px, -50%)`,
                '--marks-tab-slide-ms': `${tabSlideMs}ms`,
              }"
              aria-hidden="true"
            />
            <button
              v-for="tab in tabs"
              :key="tab.id"
              type="button"
              class="relative z-10 h-7 shrink-0 rounded-md px-2.5 font-normal whitespace-nowrap"
              role="tab"
              :data-tab="tab.id"
              :aria-selected="currentTab === tab.id"
              :class="tabClass(tab.id)"
              @click="selectTab(tab.id)"
            >
              {{ tab.label }}
            </button>
          </div>
        </div>
        <div
          v-if="canScrollLeft"
          class="pointer-events-none absolute inset-y-0 left-0 z-20 flex"
        >
          <div class="flex items-center bg-card pr-0.5">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              class="pointer-events-auto size-8 bg-transparent text-muted-foreground"
              :title="t('reader.marksTabsScrollLeft', 'Show previous tabs')"
              :aria-label="t('reader.marksTabsScrollLeft', 'Show previous tabs')"
              @click="revealTabAtEdge('left')"
            >
              <ChevronLeft class="size-3.5" />
            </Button>
          </div>
          <div class="w-3 bg-gradient-to-r from-card to-transparent" aria-hidden="true" />
        </div>
        <div
          v-if="canScrollRight"
          class="pointer-events-none absolute inset-y-0 right-0 z-20 flex"
        >
          <div class="w-3 bg-gradient-to-l from-card to-transparent" aria-hidden="true" />
          <div class="flex items-center justify-end bg-card pl-0.5">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              class="pointer-events-auto size-8 bg-transparent text-muted-foreground"
              :title="t('reader.marksTabsScrollRight', 'Show more tabs')"
              :aria-label="t('reader.marksTabsScrollRight', 'Show more tabs')"
              @click="revealTabAtEdge('right')"
            >
              <ChevronRight class="size-3.5" />
            </Button>
          </div>
        </div>
      </div>
      <PanelPinButtons
        :fixed="fixed"
        :show-pin="showPin"
        @close="emit('close')"
        @toggle-fixed="emit('toggleFixed')"
      />
    </header>
    <div class="relative min-h-0 flex-1 overflow-hidden">
      <swiper
        :key="bookTextDir"
        class="marks-panel__swiper h-full min-h-0"
        :dir="bookTextDir"
        :initial-slide="initialSlide"
        :allow-touch-move="canSwipeTabs"
        :simulate-touch="false"
        :nested="true"
        :speed="tabSlideMs"
        :threshold="12"
        :observer="true"
        :observe-parents="true"
        @swiper="onSwiper"
        @slide-change="onSlideChange"
      >
        <!--
        <swiper-slide class="marks-panel__slide" :aria-hidden="currentTab !== 'notes'">
          <NoteListPanel
            class="h-full min-h-0"
            :reader="props.reader"
            :marker="props.marker"
            @close="emit('close')"
            @open-notes="(mark, mode) => emit('openNotes', mark, mode)"
            @share="(request) => emit('share', request)"
          />
        </swiper-slide>
        -->
        <swiper-slide
          class="marks-panel__slide"
          :aria-hidden="currentTab !== 'highlights'"
          :inert="currentTab !== 'highlights'"
        >
          <MarkListPanel
            class="h-full min-h-0 px-1"
            :reader="props.reader"
            :marker="props.marker"
            :active="currentTab === 'highlights'"
            @close="emit('close')"
            @navigated="emit('navigated')"
            @open-notes="(mark, mode) => emit('openNotes', mark, mode)"
            @share="(request) => emit('share', request)"
            @ask-ai="(draft) => emit('askAi', draft)"
          />
        </swiper-slide>
        <swiper-slide
          class="marks-panel__slide"
          :aria-hidden="currentTab !== 'translates'"
          :inert="currentTab !== 'translates'"
        >
          <TranslateListPanel
            class="h-full min-h-0 px-1"
            :reader="props.reader"
            :translate-marker="props.translateMarker"
            :active="currentTab === 'translates'"
            @navigated="emit('navigated')"
            @share="(request) => emit('share', request)"
          />
        </swiper-slide>
        <swiper-slide
          class="marks-panel__slide"
          :aria-hidden="currentTab !== 'explains'"
          :inert="currentTab !== 'explains'"
        >
          <ExplainListPanel
            class="h-full min-h-0 px-1"
            :translator-deps="translatorDeps"
            :reader="props.reader"
            :active="currentTab === 'explains'"
            @navigated="emit('navigated')"
            @share="(request) => emit('share', request)"
          />
        </swiper-slide>
        <swiper-slide
          class="marks-panel__slide"
          :aria-hidden="currentTab !== 'lookups'"
          :inert="currentTab !== 'lookups'"
        >
          <LookupListPanel
            class="h-full min-h-0 px-1"
            :translator-deps="translatorDeps"
            :reader="props.reader"
            :active="currentTab === 'lookups'"
            @navigated="emit('navigated')"
            @share="(request) => emit('share', request)"
          />
        </swiper-slide>
      </swiper>
    </div>
  </aside>
</template>

<style scoped>
.marks-panel__tabs {
  scrollbar-width: none;
}

.marks-panel__tabs::-webkit-scrollbar {
  display: none;
}

.marks-panel__tab-indicator {
  -webkit-backface-visibility: hidden;
  backface-visibility: hidden;
}

.marks-panel__tab-indicator--animate {
  transition:
    transform var(--marks-tab-slide-ms, 300ms) ease,
    width var(--marks-tab-slide-ms, 300ms) ease;
}

@media (prefers-reduced-motion: reduce) {
  .marks-panel__tab-indicator--animate {
    transition: none;
  }
}

.marks-panel__swiper {
  width: 100%;
}

.marks-panel__swiper :deep(.swiper-wrapper),
.marks-panel__swiper :deep(.swiper-slide) {
  height: 100%;
}

.marks-panel__slide {
  overflow: hidden;
}
</style>
