<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { Swiper as SwiperInstance } from 'swiper'
import { Swiper, SwiperSlide } from 'swiper/vue'
import 'swiper/css'
import BookshelfPage from '@/bookshelf/BookshelfPage.vue'
import { useBookshelfStore } from '@/bookshelf'
import { resolveUiTextDirection } from '@/components/reader-chrome/textDirection'
import { useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { useHomeShellStore } from '@/stores'
import type { MobileHomeTab } from '@/stores/useHomeShellStore'
import { isSettingsDrillSection } from '@/user-center/userSectionNav'
import UserCenterPage from '@/user-center/UserCenterPage.vue'
import AppSidebar from './AppSidebar.vue'
import HomePaneBackdrop from './HomePaneBackdrop.vue'

const TAB_INDEX: Record<MobileHomeTab, number> = {
  shelf: 0,
  mine: 1,
  settings: 2,
}

const homeShell = useHomeShellStore()
const bookshelf = useBookshelfStore()
const { language } = useLocale()
const swiperInstance = ref<SwiperInstance | null>(null)
let programmaticSlides = 0
const pageDir = computed(() => {
  void language.value
  return resolveUiTextDirection()
})
const outerLocked = computed(
  () =>
    bookshelf.isEditing ||
    bookshelf.isShelfSearchOpen ||
    (homeShell.mobileHomeTab === 'settings' && isSettingsDrillSection(homeShell.settingsSection)),
)

const tabFromIndex = (index: number): MobileHomeTab => {
  if (index === 1) {
    return 'mine'
  }
  if (index === 2) {
    return 'settings'
  }
  return 'shelf'
}

const slideToTab = (tab: MobileHomeTab, speed?: number) => {
  const swiper = swiperInstance.value
  if (!swiper || homeShell.isWide || swiper.destroyed) {
    return
  }
  const index = TAB_INDEX[tab]
  if (swiper.activeIndex === index) {
    return
  }
  programmaticSlides += 1
  swiper.slideTo(index, speed ?? 0)
  void nextTick(() => {
    programmaticSlides = Math.max(0, programmaticSlides - 1)
  })
}

const applyOuterLock = (swiper: SwiperInstance) => {
  const locked = outerLocked.value
  swiper.allowTouchMove = !locked
  swiper.params.allowTouchMove = !locked
  swiper.allowSlideNext = !locked
  swiper.allowSlidePrev = !locked
}

const onSwiper = (swiper: SwiperInstance) => {
  swiperInstance.value = swiper
  swiper.changeLanguageDirection(pageDir.value)
  applyOuterLock(swiper)
  slideToTab(homeShell.mobileHomeTab, 0)
}

const leaveShelfSearch = () => {
  if (!bookshelf.isShelfSearchOpen) {
    return
  }
  bookshelf.setKeyword('')
  bookshelf.setShelfSearchOpen(false)
}

const onSlideChange = (swiper: SwiperInstance) => {
  if (programmaticSlides > 0 || !swiper.width) {
    return
  }
  const next = tabFromIndex(swiper.activeIndex)
  if (next !== 'shelf') {
    leaveShelfSearch()
  }
  homeShell.setMobileHomeTab(next)
}

watch(
  () => homeShell.mobileHomeTab,
  async (tab) => {
    if (homeShell.isWide) {
      return
    }
    if (tab !== 'shelf') {
      leaveShelfSearch()
    }
    await nextTick()
    slideToTab(tab)
  },
)

watch(pageDir, () => {
  swiperInstance.value?.changeLanguageDirection(pageDir.value)
})

watch(outerLocked, () => {
  const swiper = swiperInstance.value
  if (!swiper || swiper.destroyed) {
    return
  }
  applyOuterLock(swiper)
})

useHistoryLayer(
  () => !homeShell.isWide && homeShell.mobileHomeTab !== 'shelf',
  () => {
    if (homeShell.mobileHomeTab !== 'shelf') {
      homeShell.setMobileHomeTab('shelf')
    }
  },
)

useHistoryLayer(
  () => !homeShell.isWide && homeShell.mobileHomeTab === 'settings',
  () => {
    if (homeShell.mobileHomeTab === 'settings') {
      homeShell.setMobileHomeTab('mine')
    }
  },
)
</script>

<template>
  <swiper
    v-if="!homeShell.isWide"
    :key="pageDir"
    class="home-pager__swiper h-full w-full"
    :dir="pageDir"
    :initial-slide="TAB_INDEX[homeShell.mobileHomeTab]"
    :threshold="12"
    :resistance-ratio="0.85"
    :round-lengths="true"
    :simulate-touch="false"
    :allow-touch-move="!outerLocked"
    @swiper="onSwiper"
    @slide-change="onSlideChange"
  >
    <swiper-slide class="home-pager__slide">
      <BookshelfPage class="h-full w-full" />
    </swiper-slide>
    <swiper-slide class="home-pager__slide">
      <div class="home-pane-under-chrome relative flex h-full min-h-0 flex-col">
        <HomePaneBackdrop />
        <UserCenterPage
          embedded
          scope="account"
          class="relative z-10 min-h-0 flex-1"
        />
      </div>
    </swiper-slide>
    <swiper-slide class="home-pager__slide">
      <div class="home-pane-under-chrome relative flex h-full min-h-0 flex-col">
        <HomePaneBackdrop />
        <AppSidebar
          embedded
          class="relative z-10 min-h-0 flex-1"
        />
      </div>
    </swiper-slide>
  </swiper>
  <BookshelfPage
    v-else
    class="h-full w-full"
  />
</template>

<style scoped>
.home-pager__swiper {
  width: 100%;
  height: 100%;
  background: var(--background);
}

.home-pager__swiper :deep(.swiper-wrapper),
.home-pager__swiper :deep(.swiper-slide) {
  height: 100%;
}

.home-pager__slide {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.home-pane-under-chrome :deep(.overflow-y-auto) {
  padding-top: calc(var(--shelf-header-h, 0px) + 1rem);
  padding-bottom: calc(var(--home-tab-h, 0px) + 1rem);
}
</style>
