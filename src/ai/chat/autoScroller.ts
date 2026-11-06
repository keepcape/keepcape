import { nextTick } from 'vue'

export type ScrollToBottomType = 'auto' | 'force'

const applyScroll = (scrollerElement: HTMLElement, reverse: boolean) => {
  if (reverse) {
    scrollerElement.scrollTop = 0
    return
  }
  const allowScrollHeight = scrollerElement.scrollHeight - scrollerElement.clientHeight
  scrollerElement.scrollTop = allowScrollHeight
}

/**
 * 检测滚动条是否已经在底部了
 */
export const checkIsAtBottom = (
  scrollerElement: HTMLElement,
  reverse = false,
  specifiedDeviation?: number,
) => {
  const allowScrollHeight = scrollerElement.scrollHeight - scrollerElement.clientHeight
  const currentScrollTop = Math.abs(scrollerElement.scrollTop)
  const deviation = specifiedDeviation ?? 20
  const diff = reverse ? currentScrollTop : allowScrollHeight - currentScrollTop
  return diff <= deviation
}

export const scrollToBottom = async (
  scrollerElement: HTMLElement | null | undefined,
  reverse = false,
  type: ScrollToBottomType = 'auto',
  specifiedDeviation?: number,
) => {
  if (!scrollerElement) {
    return
  }

  if (type === 'force') {
    await nextTick()
    applyScroll(scrollerElement, reverse)
    return
  }

  const isAtBottom = checkIsAtBottom(scrollerElement, reverse, specifiedDeviation)
  await nextTick()
  if (!isAtBottom) {
    return
  }
  await nextTick()
  applyScroll(scrollerElement, reverse)
}
