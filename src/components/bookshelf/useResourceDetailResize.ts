import { onBeforeUnmount, type Ref } from 'vue'
import { createRafMove } from '@/lib/pointer/rafPointerMove'
import { clampResourceDetailWidth } from '@/bookshelf/bookshelfLayout'
import { useBookshelfStore } from '@/stores/useBookshelfStore'

type ResourceDetailResizeSession = {
  startX: number
  startWidth: number
  isRtl: boolean
}

export const useResourceDetailResize = (options: {
  pageRef: Ref<HTMLElement | null>
  pageWidth: Ref<number>
  resourceDetailWidth: Ref<number>
}) => {
  const bookshelf = useBookshelfStore()
  let detailResize: ResourceDetailResizeSession | null = null

  const isRtlPage = () =>
    !!options.pageRef.value && getComputedStyle(options.pageRef.value).direction === 'rtl'

  const applyResourceDetailResize = (clientX: number) => {
    if (!detailResize) {
      return
    }
    const delta = clientX - detailResize.startX
    const next = detailResize.startWidth + (detailResize.isRtl ? delta : -delta)
    bookshelf.setResourceDetailWidth(clampResourceDetailWidth(next, options.pageWidth.value), false)
  }

  const detailMove = createRafMove(applyResourceDetailResize)

  const onResourceDetailPointerMove = (event: PointerEvent) => {
    detailMove.schedule(event.clientX)
  }

  const endResourceDetailResize = () => {
    if (!detailResize) {
      return
    }
    detailMove.flush()
    detailResize = null
    window.removeEventListener('pointermove', onResourceDetailPointerMove)
    window.removeEventListener('pointerup', endResourceDetailResize)
    window.removeEventListener('pointercancel', endResourceDetailResize)
    bookshelf.setResourceDetailWidth(bookshelf.resourceDetailWidth, true)
  }

  const beginResourceDetailResize = (event: PointerEvent) => {
    event.preventDefault()
    detailResize = {
      startX: event.clientX,
      startWidth: options.resourceDetailWidth.value,
      isRtl: isRtlPage(),
    }
    window.addEventListener('pointermove', onResourceDetailPointerMove)
    window.addEventListener('pointerup', endResourceDetailResize)
    window.addEventListener('pointercancel', endResourceDetailResize)
  }

  onBeforeUnmount(() => {
    detailMove.cancel()
    endResourceDetailResize()
  })

  return { beginResourceDetailResize }
}
