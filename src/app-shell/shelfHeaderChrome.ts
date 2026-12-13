import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { FOLDER_TREE_BREAKPOINT } from '@/bookshelf/bookshelfLayout'
import { getHostContext, hasHostContext } from '@/hostContext'

const NATIVE_SHELF_OS = new Set(['ios', 'ipados', 'android', 'harmony', 'harmonyos'])

export const isNativeShelfHost = () => {
  if (!hasHostContext()) {
    return false
  }
  const device = getHostContext().device
  if (device.getHostType() !== 'native') {
    return false
  }
  const os = device.getOS(true)?.toLowerCase().replace(/\s/g, '') ?? ''
  return NATIVE_SHELF_OS.has(os)
}

export const readShelfViewportWidth = () => {
  if (typeof window === 'undefined') {
    return 0
  }
  return window.visualViewport?.width ?? window.innerWidth
}

/** Bar height plus the top safe inset, so the glass reaches the status bar. */
export const shelfHeaderBlockHeight = (isNativeShelf: boolean) =>
  `calc(${isNativeShelf ? '3.25rem' : '3rem'} + var(--safe-t))`

export const useShelfHeaderChrome = () => {
  const viewportWidth = ref(readShelfViewportWidth())
  const isNativeShelf = isNativeShelfHost()
  const isNarrowShelf = computed(
    () => viewportWidth.value > 0 && viewportWidth.value < FOLDER_TREE_BREAKPOINT,
  )
  const headerBlockHeight = shelfHeaderBlockHeight(isNativeShelf)

  const measure = () => {
    viewportWidth.value = readShelfViewportWidth()
  }

  onMounted(() => {
    measure()
    window.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('resize', measure)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('resize', measure)
    window.visualViewport?.removeEventListener('resize', measure)
  })

  return {
    isNarrowShelf,
    isNativeShelf,
    headerBlockHeight,
  }
}
