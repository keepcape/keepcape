import { onBeforeUnmount, type Ref } from 'vue'
import { createRafMove } from '@/lib/pointer/rafPointerMove'
import { clampFolderTreeWidth } from '@/bookshelf/bookshelfLayout'
import { useBookshelfStore } from '@/stores/useBookshelfStore'

type FolderTreeResizeSession = {
  startX: number
  startWidth: number
  isRtl: boolean
}

export const useFolderTreeResize = (options: {
  pageRef: Ref<HTMLElement | null>
  pageWidth: Ref<number>
  folderTreeWidth: Ref<number>
}) => {
  const bookshelf = useBookshelfStore()
  let folderTreeResize: FolderTreeResizeSession | null = null

  const isRtlPage = () =>
    !!options.pageRef.value && getComputedStyle(options.pageRef.value).direction === 'rtl'

  const applyFolderTreeResize = (clientX: number) => {
    if (!folderTreeResize) {
      return
    }
    const delta = clientX - folderTreeResize.startX
    const next = folderTreeResize.startWidth + (folderTreeResize.isRtl ? -delta : delta)
    bookshelf.setFolderTreeWidth(clampFolderTreeWidth(next, options.pageWidth.value), false)
  }

  const folderMove = createRafMove(applyFolderTreeResize)

  const onFolderTreePointerMove = (event: PointerEvent) => {
    folderMove.schedule(event.clientX)
  }

  const endFolderTreeResize = () => {
    if (!folderTreeResize) {
      return
    }
    folderMove.flush()
    folderTreeResize = null
    window.removeEventListener('pointermove', onFolderTreePointerMove)
    window.removeEventListener('pointerup', endFolderTreeResize)
    window.removeEventListener('pointercancel', endFolderTreeResize)
    bookshelf.setFolderTreeWidth(bookshelf.folderTreeWidth, true)
  }

  const beginFolderTreeResize = (event: PointerEvent) => {
    event.preventDefault()
    folderTreeResize = {
      startX: event.clientX,
      startWidth: options.folderTreeWidth.value,
      isRtl: isRtlPage(),
    }
    window.addEventListener('pointermove', onFolderTreePointerMove)
    window.addEventListener('pointerup', endFolderTreeResize)
    window.addEventListener('pointercancel', endFolderTreeResize)
  }

  onBeforeUnmount(() => {
    folderMove.cancel()
    endFolderTreeResize()
  })

  return { beginFolderTreeResize }
}
