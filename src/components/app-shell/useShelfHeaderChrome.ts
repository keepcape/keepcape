import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { FOLDER_TREE_BREAKPOINT } from '@/bookshelf/bookshelfLayout'
import {
  isNativeShelfHost,
  readShelfViewportWidth,
  shelfHeaderBlockHeight,
  type ShelfHeaderDevice,
} from '@/app-shell/shelfHeaderChrome'

export const useShelfHeaderChrome = (device?: ShelfHeaderDevice) => {
  const viewportWidth = ref(readShelfViewportWidth())
  const isNativeShelf = isNativeShelfHost(device)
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
