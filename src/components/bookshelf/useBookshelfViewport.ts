import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { subscribeOverlayPointerLock } from '@/lib/pointer/overlayPointerLock'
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
} from '@/bookshelf/bookshelfGridLayout'
import {
  IMPORT_GROUP_HEADER_REM,
  buildImportScrollerRows,
  captureGroupedScrollAnchor,
  scrollTopForGroupedAnchor,
  type ImportScrollerRow,
} from '@/bookshelf/importGroups'
import type { BookshelfItem } from '@/bookshelf/types'
import { useBookshelfStore } from '@/stores/useBookshelfStore'

type BookshelfScrollerExpose = {
  el?: HTMLElement
  scrollToPosition?: (position: number) => void
}

export type BookshelfListSource = 'active' | 'library' | 'imported'

export const useBookshelfViewport = (source: BookshelfListSource = 'active') => {
  const bookshelf = useBookshelfStore()
  const grouped = source === 'imported'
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

  const items = computed(() => {
    if (source === 'library') {
      return bookshelf.libraryResources
    }
    if (source === 'imported') {
      return bookshelf.importedResources
    }
    return bookshelf.filteredResources
  })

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
  const hasItems = computed(() => items.value.length > 0)
  const listItemSize = computed(() => frozenScroller.value?.listItemSize ?? liveListItemSize.value)
  const headerSize = computed(() =>
    Math.ceil(remToPx(IMPORT_GROUP_HEADER_REM, rootFontSize.value)),
  )
  const scrollLeading = computed(() => remToPx(BOOKSHELF_SCROLL_LEADING_REM, rootFontSize.value))
  const layoutState = computed(() => ({
    isList: isListMode.value,
    columnCount: isListMode.value ? listColumnCount.value : gridLayout.value.columnCount,
    itemSize: isListMode.value ? listItemSize.value : gridLayout.value.itemSize,
  }))

  const scrollerRows = computed<BookshelfRow<BookshelfItem>[]>(() =>
    groupIntoRows(items.value, gridLayout.value.columnCount),
  )
  const listRows = computed<BookshelfRow<BookshelfItem>[]>(() =>
    groupIntoRows(items.value, listColumnCount.value),
  )
  const groupedRows = computed<ImportScrollerRow[]>(() => {
    if (!grouped) {
      return []
    }
    const layout = layoutState.value
    return buildImportScrollerRows(
      items.value,
      layout.columnCount,
      layout.itemSize,
      headerSize.value,
    )
  })

  const applyScrollTop = (nextTop: number) => {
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

  const restoreScrollTop = (nextTop: number) => {
    applyScrollTop(nextTop)
    clearScrollRestore()
    scrollRestoreFrame = requestAnimationFrame(() => {
      applyScrollTop(nextTop)
      scrollRestoreTimer = window.setTimeout(() => {
        applyScrollTop(nextTop)
      }, 50)
    })
  }

  const restoreScrollAnchor = (anchor: BookshelfScrollAnchor) => {
    const layout = layoutState.value
    restoreScrollTop(
      scrollTopForBookshelfAnchor(
        anchor,
        layout.itemSize,
        layout.columnCount,
        scrollLeading.value,
      ),
    )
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
    () => items.value.length,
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
    if (grouped) {
      const previousRows = buildImportScrollerRows(
        items.value,
        prev.columnCount,
        prev.itemSize,
        headerSize.value,
      )
      const anchor = scroller
        ? captureGroupedScrollAnchor(scroller.scrollTop, previousRows, scrollLeading.value)
        : null
      await nextTick()
      measureViewport()
      await nextTick()
      if (anchor) {
        restoreScrollTop(
          scrollTopForGroupedAnchor(anchor, groupedRows.value, scrollLeading.value),
        )
      }
      return
    }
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
    groupedRows,
    listItemSize,
    listRowGap,
  }
}
