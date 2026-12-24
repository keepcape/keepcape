import { nextTick, onBeforeUnmount, type Ref } from 'vue'
import { scrollToBottom, type ScrollToBottomType } from '@/ai/chat/autoScroller'

const BOTTOM_DEVIATION = 30
const SCROLL_THROTTLE_MS = 100

export const useAutoScroller = (scrollerEl: Ref<HTMLElement | null>) => {
  let allowForceScroll = false
  let lastScrollTime = 0
  let observer: ResizeObserver | undefined
  let throttleTimer: ReturnType<typeof setTimeout> | undefined

  const getScroller = () => scrollerEl.value

  const follow = async (type?: ScrollToBottomType) => {
    lastScrollTime = Date.now()
    const mode = type ?? (allowForceScroll ? 'force' : 'auto')
    await nextTick()
    scrollToBottom(getScroller(), false, mode, BOTTOM_DEVIATION)
  }

  const followThrottled = (type?: ScrollToBottomType) => {
    const now = Date.now()
    const wait = SCROLL_THROTTLE_MS - (now - lastScrollTime)
    if (wait > 0) {
      if (!throttleTimer) {
        throttleTimer = setTimeout(() => {
          throttleTimer = undefined
          void follow(type)
        }, wait)
      }
      return Promise.resolve()
    }
    return follow(type)
  }

  const unpin = () => {
    allowForceScroll = false
    if (throttleTimer) {
      clearTimeout(throttleTimer)
      throttleTimer = undefined
    }
    const el = getScroller()
    observer?.disconnect()
    observer = undefined
    if (!el) {
      return
    }
    el.removeEventListener('wheel', unpin, true)
    el.removeEventListener('touchmove', unpin, true)
    el.removeEventListener('keyup', unpin, true)
  }

  const pin = () => {
    unpin()
    const el = getScroller()
    if (!el) {
      return
    }
    allowForceScroll = true
    observer = new ResizeObserver(() => {
      void followThrottled('force')
    })
    observer.observe(el)
    el.addEventListener('wheel', unpin, true)
    el.addEventListener('touchmove', unpin, true)
    el.addEventListener('keyup', unpin, true)
  }

  onBeforeUnmount(unpin)

  return { pin, unpin, follow, followThrottled }
}
