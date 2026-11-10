import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { subscribeOverlayPointerLock } from '@/components/ui/panel-resizer/overlayPointerLock'
import {
  applyFrozenGridLayout,
  BOOKSHELF_SCROLL_LEADING_REM,
  captureBookshelfScrollAnchor,
  computeBookshelfGridLayout,
  computeBookshelfListColumnCount,
  computeBookshelfListItemSize,
  computeBookshelfListRowGap,
  groupIntoRows,
  readRootFontSize,
  remToPx,
  ROOT_FONT_SIZE_FALLBACK,
  scrollTopForBookshelfAnchor,
  snapshotBookshelfScroller,
  type BookshelfGridLayout,
  type BookshelfRow,
  type BookshelfScrollAnchor,
  type FrozenBookshelfScroller,
} from './bookshelfGridLayout'
import type { BookshelfItem } from './types'
import { useBookshelfStore } from './useBookshelfStore'

type BookshelfScrollerExpose = {
  el?: HTMLElement
  scrollToPosition?: (position: number) => void
}

export const useBookshelfViewport = () => {
  const bookshelf = useBookshelfStore()
  const viewportRef = ref<HTMLElement | null>(null)
  const scrollerRef = ref<BookshelfScrollerExpose | null>(null)
  const containerWidth = ref(0)
  const rootFontSize = ref(ROOT_FONT_SIZE_FALLBACK)
  const frozenScroller = ref<FrozenBookshelfScroller | null>(null)
  let resizeObserver: ResizeObserver | undefined
  let rootFontObserver: MutationObserver | undefined
  let unsubscribePointerLock: (() => void) | undefined
  let unfreezeFrame = 0
  let scrollRestoreFrame = 0
  let scrollRestoreTimer = 0

  const getScrollerEl = () => {
    const exposed = scrollerRef.value?.el
    if (exposed instanceof HTMLElement) {
      return exposed
    }
    return viewportRef.value?.querySelector<HTMLElement>('.vue-recycle-scroller') ?? null
  }

  const measureViewport = () => {
    const width = getScrollerEl()?.clientWidth ?? viewportRef.value?.clientWidth ?? 0
    if (width > 0) {
      containerWidth.value = width
    }
    rootFontSize.value = readRootFontSize()
  }

  const liveGridLayout = computed(() =>
    computeBookshelfGridLayout(containerWidth.value, rootFontSize.value),
  )
  const liveListColumnCount = computed(() =>
    computeBookshelfListColumnCount(containerWidth.value, bookshelf.listMultiColumn),
  )
  const listRowGap = computed(() => computeBookshelfListRowGap(liveGridLayout.value.rowGap))
  const liveListItemSize = computed(() =>
    computeBookshelfListItemSize(liveGridLayout.value.rowGap, rootFontSize.value),
  )
  const gridLayout = computed<BookshelfGridLayout>(() =>
    applyFrozenGridLayout(liveGridLayout.value, frozenScroller.value),
  )
  const listColumnCount = computed(
    () => frozenScroller.value?.listColumnCount ?? liveListColumnCount.value,
  )
  const isListMode = computed(() => bookshelf.displayMode === 'list')
  const hasItems = computed(() => bookshelf.filteredResources.length > 0)
  const listItemSize = computed(() => frozenScroller.value?.listItemSize ?? liveListItemSize.value)
  const scrollLeading = computed(() => remToPx(BOOKSHELF_SCROLL_LEADING_REM, rootFontSize.value))
  const layoutState = computed(() => ({
    isList: isListMode.value,
    columnCount: isListMode.value ? listColumnCount.value : gridLayout.value.columnCount,
    itemSize: isListMode.value ? listItemSize.value : gridLayout.value.itemSize,
  }))

  const scrollerRows = computed<BookshelfRow<BookshelfItem>[]>(() =>
    groupIntoRows(bookshelf.filteredResources, gridLayout.value.columnCount),
  )
  const listRows = computed<BookshelfRow<BookshelfItem>[]>(() =>
    groupIntoRows(bookshelf.filteredResources, listColumnCount.value),
  )

  const applyScrollAnchor = (anchor: BookshelfScrollAnchor) => {
    const layout = layoutState.value
    const nextTop = scrollTopForBookshelfAnchor(
      anchor,
      layout.itemSize,
      layout.columnCount,
      scrollLeading.value,
    )
    if (scrollerRef.value?.scrollToPosition) {
      scrollerRef.value.scrollToPosition(nextTop)
      return
    }
    const scroller = getScrollerEl()
    if (scroller) {
      scroller.scrollTop = nextTop
    }
  }

  const clearScrollRestore = () => {
    if (scrollRestoreFrame) {
      cancelAnimationFrame(scrollRestoreFrame)
      scrollRestoreFrame = 0
    }
    if (scrollRestoreTimer) {
      window.clearTimeout(scrollRestoreTimer)
      scrollRestoreTimer = 0
    }
  }

  const restoreScrollAnchor = (anchor: BookshelfScrollAnchor) => {
    applyScrollAnchor(anchor)
    clearScrollRestore()
    scrollRestoreFrame = requestAnimationFrame(() => {
      applyScrollAnchor(anchor)
      scrollRestoreTimer = window.setTimeout(() => {
        applyScrollAnchor(anchor)
      }, 50)
    })
  }

  const freezeScroller = () => {
    if (unfreezeFrame) {
      cancelAnimationFrame(unfreezeFrame)
      unfreezeFrame = 0
    }
    if (frozenScroller.value) {
      return
    }
    frozenScroller.value = snapshotBookshelfScroller(
      liveGridLayout.value,
      liveListColumnCount.value,
      liveListItemSize.value,
    )
  }

  const unfreezeScroller = () => {
    if (unfreezeFrame) {
      cancelAnimationFrame(unfreezeFrame)
      unfreezeFrame = 0
    }
    unfreezeFrame = requestAnimationFrame(() => {
      unfreezeFrame = 0
      frozenScroller.value = null
      measureViewport()
    })
  }

  onMounted(() => {
    measureViewport()
    unsubscribePointerLock = subscribeOverlayPointerLock((isLocked) => {
      if (isLocked) {
        freezeScroller()
        return
      }
      unfreezeScroller()
    })
    if (typeof MutationObserver !== 'undefined' && document.documentElement) {
      rootFontObserver = new MutationObserver(measureViewport)
      rootFontObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'style'],
      })
    }
    if (typeof ResizeObserver === 'undefined' || !viewportRef.value) {
      return
    }
    resizeObserver = new ResizeObserver(measureViewport)
    resizeObserver.observe(viewportRef.value)
  })

  watch(
    () => bookshelf.filteredResources.length,
    async () => {
      await nextTick()
      measureViewport()
    },
  )

  watch(layoutState, async (next, prev) => {
    if (frozenScroller.value) {
      return
    }
    const shouldRestore =
      prev != null && (next.isList !== prev.isList || next.columnCount !== prev.columnCount)
    if (!shouldRestore) {
      return
    }
    const scroller = getScrollerEl()
    const anchor = scroller
      ? captureBookshelfScrollAnchor(
          scroller.scrollTop,
          prev.itemSize,
          prev.columnCount,
          scrollLeading.value,
        )
      : null
    await nextTick()
    measureViewport()
    await nextTick()
    if (anchor) {
      restoreScrollAnchor(anchor)
    }
  })

  onBeforeUnmount(() => {
    unsubscribePointerLock?.()
    if (unfreezeFrame) {
      cancelAnimationFrame(unfreezeFrame)
    }
    clearScrollRestore()
    resizeObserver?.disconnect()
    rootFontObserver?.disconnect()
  })

  return {
    viewportRef,
    scrollerRef,
    gridLayout,
    listColumnCount,
    isListMode,
    hasItems,
    scrollerRows,
    listRows,
    listItemSize,
    listRowGap,
  }
}
