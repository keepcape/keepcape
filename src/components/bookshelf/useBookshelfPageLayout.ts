import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  clampFolderTreeWidth,
  clampResourceDetailWidth,
  FOLDER_TREE_BREAKPOINT,
  RESOURCE_DETAIL_BREAKPOINT,
} from '@/bookshelf/bookshelfLayout'
import { useBookshelfStore } from '@/stores/useBookshelfStore'

export {
  clampResourceDetailWidth,
  RESOURCE_DETAIL_BREAKPOINT,
  RESOURCE_DETAIL_MAX_WIDTH,
  RESOURCE_DETAIL_MAX_WIDTH_RATIO,
  RESOURCE_DETAIL_MIN_WIDTH,
  RESOURCE_DETAIL_WIDTH,
} from '@/bookshelf/bookshelfLayout'

export const useBookshelfPageLayout = () => {
  const bookshelf = useBookshelfStore()
  const pageRef = ref<HTMLElement | null>(null)
  const pageWidth = ref(0)
  let resizeObserver: ResizeObserver | undefined

  const measurePage = () => {
    const width = pageRef.value?.clientWidth ?? 0
    if (width > 0) {
      pageWidth.value = width
    }
  }

  const canShowInlineTree = computed(() => pageWidth.value >= FOLDER_TREE_BREAKPOINT)
  const showInlineTree = computed(() => canShowInlineTree.value && bookshelf.isFolderDrawerOpen)
  const folderTreeWidth = computed(() => clampFolderTreeWidth(bookshelf.folderTreeWidth, pageWidth.value))
  const isFolderDrawerVisible = computed(
    () => pageWidth.value > 0 && !canShowInlineTree.value && bookshelf.isMobileFolderSheetOpen,
  )
  const canDockDetail = computed(() => pageWidth.value >= RESOURCE_DETAIL_BREAKPOINT)
  const resourceDetailWidth = computed(() =>
    clampResourceDetailWidth(bookshelf.resourceDetailWidth, pageWidth.value),
  )

  watch(canShowInlineTree, (isInline) => {
    if (isInline && bookshelf.isMobileFolderSheetOpen) {
      bookshelf.setMobileFolderSheetOpen(false)
    }
  })

  onMounted(() => {
    measurePage()
    if (typeof ResizeObserver === 'undefined' || !pageRef.value) {
      return
    }
    resizeObserver = new ResizeObserver(measurePage)
    resizeObserver.observe(pageRef.value)
  })

  onBeforeUnmount(() => {
    resizeObserver?.disconnect()
  })

  return {
    pageRef,
    pageWidth,
    canShowInlineTree,
    showInlineTree,
    folderTreeWidth,
    isFolderDrawerVisible,
    canDockDetail,
    resourceDetailWidth,
  }
}
