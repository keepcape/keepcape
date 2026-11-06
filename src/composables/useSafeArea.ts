import { computed, onBeforeUnmount, onMounted, reactive } from 'vue'
import {
  COMPACT_BOTTOM_MENU_PX,
  COMPACT_TOP_MENU_PX,
  HEADER_BAR_PX,
} from '@/components/reader-chrome/constants'
import { readSafeAreaInsets, type SafeAreaInsets } from './safeArea'

export const useSafeArea = () => {
  const insets = reactive<SafeAreaInsets>({
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  })

  const refresh = () => {
    Object.assign(insets, readSafeAreaInsets())
  }

  onMounted(() => {
    refresh()
    window.addEventListener('resize', refresh)
    window.visualViewport?.addEventListener('resize', refresh)
    window.visualViewport?.addEventListener('scroll', refresh)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('resize', refresh)
    window.visualViewport?.removeEventListener('resize', refresh)
    window.visualViewport?.removeEventListener('scroll', refresh)
  })

  return {
    insets,
    refresh,
    chromeTopSafe: computed(() => HEADER_BAR_PX + insets.top),
    chromeTopCompactSafe: computed(() => COMPACT_TOP_MENU_PX + insets.top),
    chromeBottomCompactSafe: computed(() => COMPACT_BOTTOM_MENU_PX + insets.bottom),
  }
}
