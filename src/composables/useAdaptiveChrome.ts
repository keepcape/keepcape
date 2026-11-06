import { computed, onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import {
  resolveIsCompactChrome,
  resolveLayoutSize,
  resolvePointerClass,
  type LayoutSize,
  type PointerClass,
} from './adaptiveChrome'

const readWidth = (hostEl?: Ref<HTMLElement | null>) => {
  const fromHost = hostEl?.value?.clientWidth ?? 0
  if (fromHost > 0) {
    return fromHost
  }
  if (typeof window !== 'undefined') {
    return window.innerWidth
  }
  return 0
}

export const useAdaptiveChrome = (hostEl?: Ref<HTMLElement | null>) => {
  const width = ref(readWidth(hostEl))
  const pointerClass = ref<PointerClass>(resolvePointerClass())
  let resizeObserver: ResizeObserver | undefined
  const mediaUnsubs: Array<() => void> = []

  const measure = () => {
    width.value = readWidth(hostEl)
    pointerClass.value = resolvePointerClass()
  }

  const layoutSize = computed<LayoutSize>(() => resolveLayoutSize(width.value))
  const isCompactChrome = computed(() => resolveIsCompactChrome(width.value, pointerClass.value))
  const isCoarsePointer = computed(() => pointerClass.value !== 'fine')

  onMounted(() => {
    measure()
    if (typeof window === 'undefined') {
      return
    }
    window.addEventListener('resize', measure)
    for (const query of ['(any-pointer: coarse)', '(any-pointer: fine)']) {
      if (typeof window.matchMedia !== 'function') {
        continue
      }
      const media = window.matchMedia(query)
      const onChange = () => measure()
      if (typeof media.addEventListener === 'function') {
        media.addEventListener('change', onChange)
        mediaUnsubs.push(() => media.removeEventListener('change', onChange))
        continue
      }
      media.addListener?.(onChange)
      mediaUnsubs.push(() => media.removeListener?.(onChange))
    }
    if (hostEl?.value && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(measure)
      resizeObserver.observe(hostEl.value)
    }
  })

  onBeforeUnmount(() => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', measure)
    }
    mediaUnsubs.forEach((off) => off())
    resizeObserver?.disconnect()
  })

  return {
    width,
    layoutSize,
    pointerClass,
    isCompactChrome,
    isCoarsePointer,
    measure,
  }
}
