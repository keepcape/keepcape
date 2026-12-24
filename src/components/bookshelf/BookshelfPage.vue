<script setup lang="ts">
import { shelfPorts } from '@/components/bookshelf/shelfPorts'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Swiper as SwiperInstance } from 'swiper'
import { Swiper, SwiperSlide } from 'swiper/vue'
import 'swiper/css'
import { LoaderCircle, X } from '@lucide/vue'
import { useHomeShellStore, useWorkspaceStore } from '@/stores'
import { useHistoryLayer } from '@/composables'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { PanelResizer } from '@/components/ui/panel-resizer'
import { resolveUiTextDirection } from '@/components/reader-chrome/textDirection'
import { useLocale } from '@/i18n'
import { formatFileSize } from '@foxycape/core/kernal/common/data'
import { DomNotifier } from '@/notifier/DomNotifier'
import AutoEnrichSettingsDialog from './AutoEnrichSettingsDialog.vue'
import BatchDeleteDialog from './BatchDeleteDialog.vue'
import DeleteResourceDialog from './DeleteResourceDialog.vue'
import StopSyncDialog from './StopSyncDialog.vue'
import BatchMoveDialog from './BatchMoveDialog.vue'
import BookshelfBatchBar from './BookshelfBatchBar.vue'
import BookshelfResourceList from './BookshelfResourceList.vue'
import EditResourceDetailDialog from './EditResourceDetailDialog.vue'
import EditResourceDialog from './EditResourceDialog.vue'
import FolderDrawer from './FolderDrawer.vue'
import FolderTree from './FolderTree.vue'
import ResourceActionSheet from './ResourceActionSheet.vue'
import ResourceDetailSidebar from './ResourceDetailSidebar.vue'
import ResourceItemMorePopover from './ResourceItemMorePopover.vue'
import ContinueReadingStrip from './ContinueReadingStrip.vue'
import FolderBrowseCapsule from './FolderBrowseCapsule.vue'
import ImportPanel from './ImportPanel.vue'
import ResumeHookViewer from './ResumeHookViewer.vue'
import { useResumeHookStore } from '@/stores/useResumeHookStore'
import { pickContinueReading } from '@/bookshelf/continueReading'
import type { BookshelfItem, ResourceDetailEditType, ResourceItemMenuAnchor } from '@/bookshelf/types'
import { ALL_FOLDER_ID, UNCATEGORIZED_FOLDER_ID, resourceKey } from '@/bookshelf/types'
import { collectOfficialCloudTargets } from '@/bookshelf/syncStatus'
import { clearShelfSwipeClaim, markShelfSwipeClaim } from '@/bookshelf/shelfSwipeClaim'
import type { AiReplyLanguageDeps } from '@/ai/chat/aiPrefs'
import type { SegmentSummaryGeneratorContextDeps } from '@/ai/summary/useSegmentSummaryGenerator'
import { getHostContext, hasHostContext } from '@/hostContext'
import { toChatServiceDeps } from '@/hostPorts'
import { tabBookIds } from '@/ai/bookIdentity'
import { useBookshelfPageLayout } from '@/components/bookshelf/useBookshelfPageLayout'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { useFolderTreeResize } from '@/components/bookshelf/useFolderTreeResize'
import { useResourceDetailResize } from '@/components/bookshelf/useResourceDetailResize'

const { t, language } = useLocale()
const notifier = new DomNotifier()
const bookshelf = useBookshelfStore()
const workspace = useWorkspaceStore()
const homeShell = useHomeShellStore()
const resumeHook = useResumeHookStore()
const {
  pageRef,
  pageWidth,
  canShowInlineTree,
  showInlineTree,
  folderTreeWidth,
  isFolderDrawerVisible,
  canDockDetail,
  resourceDetailWidth,
} = useBookshelfPageLayout()
const { beginFolderTreeResize } = useFolderTreeResize({
  pageRef,
  pageWidth,
  folderTreeWidth,
})
/** 与 PanelResizer 的布局宽度一致，收起时一并裁掉。 */
const FOLDER_TREE_RESIZER_PX = 1
const FOLDER_TREE_SLIDE_MS = 240
type FolderSlidePhase = 'idle' | 'prep-open' | 'open' | 'prep-close' | 'close'
const folderSlidePhase = ref<FolderSlidePhase>('idle')
let folderSlideGeneration = 0
let folderSlideFrame = 0
let folderSlideTimer = 0
const folderTrackPx = computed(() => folderTreeWidth.value + FOLDER_TREE_RESIZER_PX)
const isFolderTrackOverlay = computed(() => folderSlidePhase.value !== 'idle')
const isFolderTrackOffscreen = computed(
  () => folderSlidePhase.value === 'prep-open' || folderSlidePhase.value === 'close',
)
const isFolderShelfShifted = computed(
  () => folderSlidePhase.value === 'open' || folderSlidePhase.value === 'prep-close',
)
const isFolderTrackMotion = computed(
  () => folderSlidePhase.value === 'open' || folderSlidePhase.value === 'close',
)
const folderTrackLayoutWidth = computed(() => {
  if (isFolderTrackOverlay.value || showInlineTree.value) {
    return `${folderTrackPx.value}px`
  }
  return '0px'
})
const clipFolderTree = computed(() => !showInlineTree.value || isFolderTrackOverlay.value)
const prefersReducedFolderMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches
const stopFolderTreeSlide = () => {
  folderSlideGeneration += 1
  folderSlidePhase.value = 'idle'
  if (folderSlideFrame) {
    cancelAnimationFrame(folderSlideFrame)
    folderSlideFrame = 0
  }
  window.clearTimeout(folderSlideTimer)
  folderSlideTimer = 0
}
const beginFolderSlide = (opening: boolean) => {
  const generation = ++folderSlideGeneration
  window.clearTimeout(folderSlideTimer)
  folderSlideTimer = 0
  if (folderSlideFrame) {
    cancelAnimationFrame(folderSlideFrame)
    folderSlideFrame = 0
  }
  folderSlidePhase.value = opening ? 'prep-open' : 'prep-close'
  void nextTick(() => {
    if (generation !== folderSlideGeneration) {
      return
    }
    folderSlideFrame = requestAnimationFrame(() => {
      folderSlideFrame = requestAnimationFrame(() => {
        folderSlideFrame = 0
        if (generation !== folderSlideGeneration) {
          return
        }
        folderSlidePhase.value = opening ? 'open' : 'close'
        folderSlideTimer = window.setTimeout(() => {
          if (generation !== folderSlideGeneration) {
            return
          }
          folderSlidePhase.value = 'idle'
        }, FOLDER_TREE_SLIDE_MS + 80)
      })
    })
  })
}
const onFolderTrackTransitionEnd = (event: TransitionEvent) => {
  if (event.propertyName !== 'transform' || event.target !== event.currentTarget) {
    return
  }
  if (folderSlidePhase.value !== 'open' && folderSlidePhase.value !== 'close') {
    return
  }
  stopFolderTreeSlide()
}
const onFolderTreeResizeStart = (event: PointerEvent) => {
  stopFolderTreeSlide()
  beginFolderTreeResize(event)
}
watch(
  [canShowInlineTree, () => bookshelf.isFolderDrawerOpen],
  ([canInline, isOpen], prev) => {
    if (!prev) {
      return
    }
    const [prevCanInline, prevOpen] = prev
    if (!canInline || !prevCanInline) {
      stopFolderTreeSlide()
      return
    }
    if (isOpen === prevOpen) {
      return
    }
    if (prefersReducedFolderMotion()) {
      stopFolderTreeSlide()
      return
    }
    beginFolderSlide(isOpen)
  },
)
onBeforeUnmount(() => {
  stopFolderTreeSlide()
})
const { beginResourceDetailResize } = useResourceDetailResize({
  pageRef,
  pageWidth,
  resourceDetailWidth,
})
const isShelfEmpty = computed(
  () => !bookshelf.isInitialLoading && bookshelf.resources.length === 0,
)
const autoEnrichDeps = computed(() => {
  if (!hasHostContext()) {
    return {
      replyLanguageDeps: {} as AiReplyLanguageDeps,
    }
  }
  const { storage, locale, httpClient } = getHostContext()
  return {
    replyLanguageDeps: { httpClient, storage, locale },
  }
})
const summaryDeps = computed((): SegmentSummaryGeneratorContextDeps => {
  if (!hasHostContext()) {
    return {} as SegmentSummaryGeneratorContextDeps
  }
  return toChatServiceDeps(getHostContext(), {
    findOpenTabSource: (simpleId) => {
      for (const tab of Object.values(workspace.tabs)) {
        if (tab?.url == null) {
          continue
        }
        if (tabBookIds(tab).includes(simpleId)) {
          return { url: tab.url, payload: tab.payload }
        }
      }
      return undefined
    },
  })
})

const heldExternalOffer = ref<{ fileName?: string } | null>(null)
watch(
  () => bookshelf.externalShelfOffer,
  (offer) => {
    if (offer) {
      heldExternalOffer.value = offer
    }
  },
)
const sheetResource = ref<BookshelfItem | null>(null)
const hookResource = ref<BookshelfItem | null>(null)
const menuKey = ref('')
const menuAnchor = ref<DOMRect | null>(null)
const editResource = ref<BookshelfItem | null>(null)
const detailEditType = ref<ResourceDetailEditType | null>(null)
const moveResources = ref<BookshelfItem[] | null>(null)
const isBatchMoveOpen = ref(false)
const isBatchDeleteOpen = ref(false)
const deleteResourceTarget = ref<BookshelfItem | null>(null)
const stopSyncResources = ref<BookshelfItem[]>([])
const isActionSheetOpen = computed(() => sheetResource.value != null)
const menuResource = computed(
  () => bookshelf.resources.find((item) => resourceKey(item) === menuKey.value) ?? null,
)
const isMoreMenuOpen = computed(() => menuResource.value != null && menuAnchor.value != null)
const isEditDialogOpen = computed(() => editResource.value != null)
const isMoveDialogOpen = computed(() => isBatchMoveOpen.value || moveResources.value != null)
const detailResource = computed(() => bookshelf.detailResource)
const isDetailOpen = computed(() => detailResource.value != null)
const isDetailDocked = computed(
  () => isDetailOpen.value && canDockDetail.value && bookshelf.isResourceDetailPinned,
)
const isDetailFloating = computed(() => isDetailOpen.value && !isDetailDocked.value)
const isDetailEditOpen = computed(() => detailEditType.value != null && detailResource.value != null)
const isMobileDetailOpen = computed(() => isDetailOpen.value && !canDockDetail.value)
const isAutoEnrichSettingsOpen = computed(() => bookshelf.isAutoEnrichSettingsOpen)
const continueReading = computed(() =>
  bookshelf.isEditing ||
  bookshelf.isInitialLoading ||
  bookshelf.isShelfSearchOpen ||
  !bookshelf.showContinueReading ||
  bookshelf.isMobileFolderBrowse
    ? null
    : pickContinueReading(bookshelf.resources),
)
const showFolderBrowseCapsule = computed(
  () => bookshelf.isMobileFolderBrowse && !bookshelf.isEditing,
)
const mobileFolderBrowseName = computed(() => {
  if (bookshelf.resolvedFolderId === UNCATEGORIZED_FOLDER_ID) {
    return t('bookshelf.folderUncategorized', 'Uncategorized')
  }
  return bookshelf.folders.find((folder) => folder.id === bookshelf.resolvedFolderId)?.name ?? ''
})
const hookSpotlightId = computed(
  () => pickContinueReading(bookshelf.resources)?.latest.simpleId ?? '',
)
const shelfDir = computed(() => {
  void language.value
  return resolveUiTextDirection()
})
const swiperInstance = ref<SwiperInstance | null>(null)
const showImportedSlide = computed(() => !isShelfEmpty.value)
const shelfSlideIndex = computed(() =>
  showImportedSlide.value && bookshelf.shelfFilter === 'recent' ? 1 : 0,
)
const syncSwiperLocks = (swiper: SwiperInstance) => {
  if (bookshelf.isEditing) {
    swiper.allowTouchMove = false
    swiper.params.allowTouchMove = false
    swiper.params.touchReleaseOnEdges = false
    swiper.allowSlideNext = false
    swiper.allowSlidePrev = false
    return
  }
  swiper.allowTouchMove = true
  swiper.params.allowTouchMove = true
  swiper.params.touchReleaseOnEdges = !homeShell.isWide
  swiper.allowSlideNext = showImportedSlide.value
  swiper.allowSlidePrev = swiper.activeIndex > 0
}
const slideToShelf = (index: number, speed?: number) => {
  const swiper = swiperInstance.value
  if (!swiper) {
    return
  }
  const target = showImportedSlide.value ? index : 0
  syncSwiperLocks(swiper)
  if (swiper.activeIndex === target) {
    return
  }
  swiper.slideTo(target, speed)
}
const onSwiper = (swiper: SwiperInstance) => {
  swiperInstance.value = swiper
  swiper.changeLanguageDirection(shelfDir.value)
  syncSwiperLocks(swiper)
  slideToShelf(shelfSlideIndex.value, 0)
}
watch(
  () => bookshelf.isEditing,
  () => {
    const swiper = swiperInstance.value
    if (!swiper || swiper.destroyed) {
      return
    }
    syncSwiperLocks(swiper)
  },
)
const onShelfSliderMove = () => {
  const swiper = swiperInstance.value
  if (!swiper) {
    clearShelfSwipeClaim()
    return
  }
  markShelfSwipeClaim(swiper.swipeDirection, swiper.isEnd)
}
const onShelfTouchEnd = () => {
  clearShelfSwipeClaim()
}
const onShelfSlideChange = (swiper: SwiperInstance) => {
  syncSwiperLocks(swiper)
  if (!showImportedSlide.value) {
    return
  }
  const index = swiper.activeIndex === 1 ? 1 : 0
  const currentIndex = bookshelf.shelfFilter === 'recent' ? 1 : 0
  if (index === currentIndex) {
    return
  }
  const next = index === 1 ? 'recent' : bookshelf.libraryShelfFilter
  if (next === bookshelf.shelfFilter) {
    return
  }
  bookshelf.setShelfFilter(next)
}
watch(
  () => bookshelf.isShelfSearchOpen,
  (open) => {
    if (open) {
      swiperInstance.value = null
      clearShelfSwipeClaim()
    }
  },
)
watch(
  () => bookshelf.shelfFilter,
  async () => {
    if (bookshelf.isShelfSearchOpen) {
      return
    }
    await nextTick()
    swiperInstance.value?.update()
    slideToShelf(shelfSlideIndex.value)
  },
)
watch(
  isShelfEmpty,
  (empty) => {
    if (!empty || bookshelf.shelfFilter !== 'recent') {
      return
    }
    bookshelf.setShelfFilter(bookshelf.libraryShelfFilter)
  },
  { immediate: true },
)
watch(showImportedSlide, async () => {
  if (bookshelf.isShelfSearchOpen) {
    return
  }
  await nextTick()
  const swiper = swiperInstance.value
  if (!swiper) {
    return
  }
  swiper.update()
  slideToShelf(shelfSlideIndex.value, 0)
})
const showContinueReadingDismissHint = ref(false)
const CONTINUE_READING_DISMISS_HINT_MS = 3500
let continueReadingDismissHintTimer: ReturnType<typeof setTimeout> | undefined

const clearContinueReadingDismissHint = () => {
  showContinueReadingDismissHint.value = false
  if (continueReadingDismissHintTimer) {
    clearTimeout(continueReadingDismissHintTimer)
    continueReadingDismissHintTimer = undefined
  }
}

let didAttemptColdStartResume = false

const maybeResumeColdStart = async () => {
  if (!workspace.isColdStartPending || didAttemptColdStartResume) {
    return false
  }
  didAttemptColdStartResume = true
  if (workspace.hasOpenedWorkspace || workspace.view === 'workspace') {
    return false
  }
  const target = await bookshelf.readColdStartResume(shelfPorts())
  if (!target?.simpleId) {
    return false
  }
  return bookshelf.openResource(shelfPorts(), target, { quiet: true })
}

const SHELF_RETURN_IGNORE_MS = 400
let ignoreActionsUntil = 0

const closeHookViewer = () => {
  hookResource.value = null
}

const dismissLocalOverlays = () => {
  closeMoreMenu()
  sheetResource.value = null
  closeHookViewer()
  deleteResourceTarget.value = null
  stopSyncResources.value = []
}

const dismissShelfReturnOverlays = () => {
  dismissLocalOverlays()
  ignoreActionsUntil = Date.now() + SHELF_RETURN_IGNORE_MS
}

const openResource = (resource: BookshelfItem) => {
  if (workspace.hasOpenedWorkspace) {
    workspace.showWorkspace()
  }
  closeDetailStack()
  return bookshelf.openResource(shelfPorts(), resource)
}

const onContinueReading = () => {
  if (continueReading.value) {
    void openResource(continueReading.value.latest)
  }
}

const onCloseContinueReading = () => {
  const shouldHint = !bookshelf.continueReadingDismissHintShown
  bookshelf.setShowContinueReading(false)
  if (!shouldHint) {
    return
  }
  bookshelf.markContinueReadingDismissHintShown()
  clearContinueReadingDismissHint()
  showContinueReadingDismissHint.value = true
  continueReadingDismissHintTimer = setTimeout(() => {
    showContinueReadingDismissHint.value = false
    continueReadingDismissHintTimer = undefined
  }, CONTINUE_READING_DISMISS_HINT_MS)
}

const closeMoveDialog = () => {
  isBatchMoveOpen.value = false
  moveResources.value = null
}

const closeDetail = () => {
  bookshelf.closeResourceDetail()
  detailEditType.value = null
}

const closeMoreMenu = () => {
  menuKey.value = ''
  menuAnchor.value = null
}

const closeDetailStack = () => {
  closeDetail()
  closeMoreMenu()
  sheetResource.value = null
}

useHistoryLayer(
  () => hookResource.value != null,
  closeHookViewer,
)
useHistoryLayer(isFolderDrawerVisible, () => bookshelf.dismissFolderList())
let keepFolderOnBrowseExit = false
onBeforeUnmount(() => {
  keepFolderOnBrowseExit = true
})
const requestExitMobileFolderBrowse = (keepFolder: boolean) => {
  keepFolderOnBrowseExit = keepFolder
  if (bookshelf.isMobileFolderBrowse) {
    bookshelf.isMobileFolderBrowse = false
  }
  bookshelf.endMobileFolderBrowse(keepFolder)
}
useHistoryLayer(
  () => bookshelf.isMobileFolderBrowse,
  () => {
    const keepFolder = keepFolderOnBrowseExit
    keepFolderOnBrowseExit = false
    bookshelf.endMobileFolderBrowse(keepFolder)
  },
)
const isNarrowShelf = computed(() => pageWidth.value > 0 && !canShowInlineTree.value)
const onOpenFolderBrowse = () => {
  bookshelf.setMobileFolderSheetOpen(true)
}
const onCloseFolderBrowse = () => {
  requestExitMobileFolderBrowse(false)
}
useHistoryLayer(isActionSheetOpen, () => {
  sheetResource.value = null
})
useHistoryLayer(
  () => bookshelf.isEditing,
  () => bookshelf.setEditing(false),
)
useHistoryLayer(isMoreMenuOpen, closeMoreMenu)
useHistoryLayer(isEditDialogOpen, () => {
  editResource.value = null
})
useHistoryLayer(isMoveDialogOpen, () => {
  closeMoveDialog()
})
useHistoryLayer(isBatchDeleteOpen, () => {
  isBatchDeleteOpen.value = false
})
useHistoryLayer(
  () => deleteResourceTarget.value != null,
  () => {
    deleteResourceTarget.value = null
  },
)
useHistoryLayer(
  () => stopSyncResources.value.length > 0,
  () => {
    stopSyncResources.value = []
  },
)
useHistoryLayer(isDetailFloating, () => {
  if (canDockDetail.value && bookshelf.isResourceDetailPinned) {
    return
  }
  closeDetail()
})
useHistoryLayer(isDetailEditOpen, () => {
  detailEditType.value = null
})
useHistoryLayer(isAutoEnrichSettingsOpen, () => {
  bookshelf.closeAutoEnrichSettings()
})

watch(
  () => workspace.view,
  (next) => {
    if (next === 'workspace') {
      dismissLocalOverlays()
    }
  },
)

watch(
  () => workspace.hasOpenedWorkspace,
  (open, wasOpen) => {
    if (wasOpen && !open) {
      void bookshelf.consumeExternalOpenOffer(shelfPorts())
    }
  },
)

watch(
  () => workspace.isShelfFromWorkspace,
  (isOpen) => {
    if (isOpen) {
      dismissShelfReturnOverlays()
    }
  },
)

const onItemActions = (resource: BookshelfItem, origin?: ResourceItemMenuAnchor) => {
  if (bookshelf.isEditing || Date.now() < ignoreActionsUntil) {
    return
  }
  if (origin?.type !== 'more') {
    return
  }
  const key = resourceKey(resource)
  if (menuKey.value === key) {
    closeMoreMenu()
    return
  }
  sheetResource.value = null
  menuKey.value = key
  menuAnchor.value = origin.rect
}

const onItemEdit = (resource: BookshelfItem) => {
  sheetResource.value = null
  closeMoreMenu()
  editResource.value = resource
}

const onSheetEdit = () => {
  const resource = sheetResource.value
  if (resource) {
    onItemEdit(resource)
  }
}

const onItemMove = (resource: BookshelfItem) => {
  sheetResource.value = null
  closeMoreMenu()
  isBatchDeleteOpen.value = false
  isBatchMoveOpen.value = false
  moveResources.value = [resource]
}

const onSheetMove = () => {
  const resource = sheetResource.value
  if (resource) {
    onItemMove(resource)
  }
}

const onItemDetail = (resource: BookshelfItem) => {
  sheetResource.value = null
  closeMoreMenu()
  bookshelf.openResourceDetail(shelfPorts(), summaryDeps.value, resource)
}

const onContinueReadingDetail = () => {
  if (continueReading.value) {
    onItemDetail(continueReading.value.latest)
  }
}

const hookViewerItem = computed(() =>
  hookResource.value ? resumeHook.cardHookItem(hookResource.value) : undefined,
)

const onItemHook = (resource: BookshelfItem) => {
  hookResource.value = resource
}

const continueFromHook = () => {
  const resource = hookResource.value
  closeHookViewer()
  if (resource) {
    openResource(resource)
  }
}

const onSheetDetail = () => {
  const resource = sheetResource.value
  if (resource) {
    bookshelf.openResourceDetail(shelfPorts(), summaryDeps.value, resource)
  }
}

const onMenuDetail = () => {
  if (menuResource.value) {
    onItemDetail(menuResource.value)
  }
}

const onMenuEdit = () => {
  if (menuResource.value) {
    onItemEdit(menuResource.value)
  }
}

const onMenuMove = () => {
  if (menuResource.value) {
    onItemMove(menuResource.value)
  }
}

const onDeleteResource = (resource: BookshelfItem) => {
  sheetResource.value = null
  closeMoreMenu()
  deleteResourceTarget.value = resource
}

const onMenuDelete = () => {
  if (menuResource.value) {
    onDeleteResource(menuResource.value)
  }
}

const onSheetDelete = () => {
  if (sheetResource.value) {
    onDeleteResource(sheetResource.value)
  }
}

const reportAllowSync = (result: { ok: boolean; freedBytes: number }) => {
  if (!result.ok) {
    notifier.error(t('bookshelf.doNotSyncFailed', 'Could not remove the cloud file. Please try again.'))
    return
  }
  if (result.freedBytes > 0) {
    notifier.success(t(
      'bookshelf.doNotSyncFreed',
      'Stopped syncing and freed {size}',
      { size: formatFileSize(result.freedBytes) },
    ))
  }
}

const onConfirmNoSync = async (resource: BookshelfItem) => {
  const targets = await collectOfficialCloudTargets([resource], (item) => bookshelf.loadFullResource(shelfPorts(), item))
  closeMoreMenu()
  sheetResource.value = null
  if (targets.length === 0) {
    reportAllowSync(await bookshelf.setResourceAllowSync(shelfPorts(), resource, false))
    return
  }
  stopSyncResources.value = targets
}

const onMenuConfirmNoSync = () => {
  if (menuResource.value) {
    void onConfirmNoSync(menuResource.value)
  }
}

const onSheetConfirmNoSync = () => {
  if (sheetResource.value) {
    void onConfirmNoSync(sheetResource.value)
  }
}

const onConfirmStopSync = async () => {
  const resource = stopSyncResources.value[0]
  stopSyncResources.value = []
  if (!resource) {
    return
  }
  reportAllowSync(await bookshelf.setResourceAllowSync(shelfPorts(), resource, false))
}

const onDetailEdit = (type: ResourceDetailEditType) => {
  detailEditType.value = type
}

const onDetailTitleEdit = () => {
  if (detailResource.value) {
    onItemEdit(detailResource.value)
  }
}

const onDetailMove = () => {
  if (detailResource.value) {
    onItemMove(detailResource.value)
  }
}

const onDetailDelete = () => {
  if (detailResource.value) {
    onDeleteResource(detailResource.value)
  }
}

const onDetailConfirmNoSync = () => {
  if (detailResource.value) {
    void onConfirmNoSync(detailResource.value)
  }
}

const onBatchMove = () => {
  moveResources.value = null
  isBatchDeleteOpen.value = false
  isBatchMoveOpen.value = true
}

const onBatchDelete = () => {
  isBatchMoveOpen.value = false
  isBatchDeleteOpen.value = true
}

onMounted(() => {
  bookshelf.bindShelfEvents(shelfPorts())
  void (async () => {
    let opened = false
    try {
      const launched = hasHostContext()
        ? (await getHostContext().openLaunchFile?.()) === true
        : false
      opened = launched || (await maybeResumeColdStart())
    } catch {
      opened = false
    } finally {
      workspace.finishColdStart()
    }
    if (!opened) {
      await bookshelf.loadResources(shelfPorts())
    }
    await bookshelf.finishInitialShelf(shelfPorts())
  })()
})

onBeforeUnmount(() => {
  clearContinueReadingDismissHint()
  clearShelfSwipeClaim()
})

watch(
  () => workspace.view,
  (view) => {
    if (view === 'home') {
      void bookshelf.loadResources(shelfPorts())
    }
  },
)

watch(() => bookshelf.selectedFolderId, () => {
  if (!canShowInlineTree.value && bookshelf.isMobileFolderSheetOpen) {
    bookshelf.closeMobileFolderSheetKeepingSelection()
  }
})

watch(
  () => [isNarrowShelf.value, bookshelf.selectedFolderId, bookshelf.resolvedFolderId] as const,
  ([narrow, folderId, resolved]) => {
    if (narrow && resolved !== ALL_FOLDER_ID) {
      bookshelf.beginMobileFolderBrowse()
      return
    }
    if (!bookshelf.isMobileFolderBrowse) {
      return
    }
    if (!narrow) {
      requestExitMobileFolderBrowse(true)
      return
    }
    if (folderId === ALL_FOLDER_ID) {
      requestExitMobileFolderBrowse(false)
    }
  },
)

watch(
  () => bookshelf.isEditing,
  (isEditing) => {
    if (!isEditing) {
      isBatchMoveOpen.value = false
      isBatchDeleteOpen.value = false
      return
    }
    closeMoreMenu()
  },
)

watch(
  () => bookshelf.selectedCount,
  (count) => {
    if (count === 0) {
      isBatchMoveOpen.value = false
      isBatchDeleteOpen.value = false
    }
  },
)

watch(detailResource, (resource) => {
  if (bookshelf.detailKey && !resource) {
    closeDetail()
  }
})

watch(menuResource, (resource) => {
  if (menuKey.value && !resource) {
    closeMoreMenu()
  }
})

watch(
  () => bookshelf.errorMessage,
  (message) => {
    if (message !== 'record') {
      return
    }
    notifier.error(
      t('bookshelf.recordMissing', 'This shelf entry cannot be opened.'),
      { duration: 5000 },
    )
    bookshelf.errorMessage = ''
  },
  { flush: 'sync' },
)
</script>

<template>
  <div
    ref="pageRef"
    class="relative isolate flex h-full w-full overflow-hidden"
    :class="isShelfEmpty ? '' : 'bg-background'"
    :style="{
      '--folder-tree-slide-ms': `${FOLDER_TREE_SLIDE_MS}ms`,
      '--folder-track-width': `${folderTrackPx}px`,
    }"
    data-id="bookshelf-page"
    @dragstart.prevent
    @dragover.prevent
    @drop.prevent
  >
    <div
      v-if="canShowInlineTree"
      class="bookshelf-folder-track flex h-full min-w-0 shrink-0"
      :class="[
        isFolderTrackOverlay ? 'is-overlay' : '',
        isFolderTrackOffscreen ? 'is-offscreen' : '',
        isFolderTrackMotion ? 'is-motion' : '',
        clipFolderTree ? 'overflow-hidden' : 'overflow-visible',
      ]"
      :style="{ width: folderTrackLayoutWidth }"
      :inert="!showInlineTree"
      :aria-hidden="showInlineTree ? undefined : true"
      @transitionend="onFolderTrackTransitionEnd"
    >
      <div class="h-full min-w-0 flex-1 overflow-hidden">
        <FolderTree
          class="h-full shrink-0 border-e-0"
          :style="{ width: `${folderTreeWidth}px` }"
        />
      </div>
      <PanelResizer @pointerdown="onFolderTreeResizeStart" />
    </div>
    <div
      class="bookshelf-shelf relative flex min-h-0 min-w-0 flex-1"
      :class="[
        isFolderShelfShifted ? 'is-shifted' : '',
        isFolderTrackMotion ? 'is-motion' : '',
      ]"
    >
      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          v-if="bookshelf.importProgress || bookshelf.errorMessage"
          class="shrink-0 pt-[var(--shelf-header-h,0px)]"
        >
        <div
          v-if="bookshelf.importProgress"
          class="border-b px-4 py-2"
          data-id="bookshelf-import-progress"
        >
          <div class="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span class="min-w-0 truncate">
              {{
                t('bookshelf.importing', 'Importing {current}/{total} · {fileName}', bookshelf.importProgress)
              }}
            </span>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              class="shrink-0 text-muted-foreground hover:bg-accent hover:text-foreground"
              data-id="bookshelf-cancel-import"
              :title="t('bookshelf.cancelImport', 'Cancel import')"
              @click="bookshelf.cancelImport()"
            >
              <X class="size-4" />
            </Button>
          </div>
          <div class="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
            <div
              class="h-full bg-primary transition-[width] duration-200"
              :style="{
                width: `${
                  bookshelf.importProgress.total > 0
                    ? (bookshelf.importProgress.current / bookshelf.importProgress.total) * 100
                    : 0
                }%`,
              }"
            />
          </div>
        </div>
        <p
          v-if="bookshelf.errorMessage"
          class="px-4 py-2 text-sm text-destructive"
          data-id="bookshelf-error"
        >
          {{ bookshelf.errorMessage }}
        </p>
        </div>
        <div class="relative min-h-0 flex-1">
          <BookshelfResourceList
            v-if="bookshelf.isShelfSearchOpen"
            :summary-deps="summaryDeps"
            :open-menu-key="menuKey"
            :has-continue-reading="!!continueReading || showFolderBrowseCapsule"
            :hook-spotlight-id="hookSpotlightId"
            :page-width="pageWidth"
            @actions="onItemActions"
            @detail="onItemDetail"
            @hook="onItemHook"
            @open="openResource"
          />
          <swiper
            v-else
            :key="shelfDir"
            class="bookshelf-page__swiper h-full min-h-0"
            :dir="shelfDir"
            :initial-slide="shelfSlideIndex"
            :threshold="12"
            :resistance-ratio="homeShell.isWide ? 0 : 0.85"
            :simulate-touch="false"
            :nested="true"
            :allow-touch-move="!bookshelf.isEditing"
            :touch-release-on-edges="!homeShell.isWide && !bookshelf.isEditing"
            :observer="true"
            :observe-parents="true"
            @swiper="onSwiper"
            @slide-change="onShelfSlideChange"
            @slider-move="onShelfSliderMove"
            @touch-end="onShelfTouchEnd"
          >
            <swiper-slide
              class="bookshelf-page__slide"
              :aria-hidden="showImportedSlide && bookshelf.shelfFilter === 'recent'"
              :inert="showImportedSlide && bookshelf.shelfFilter === 'recent'"
            >
              <BookshelfResourceList
                source="library"
                :summary-deps="summaryDeps"
                :open-menu-key="menuKey"
                :has-continue-reading="!!continueReading || showFolderBrowseCapsule"
                :hook-spotlight-id="hookSpotlightId"
                :page-width="pageWidth"
                @actions="onItemActions"
                @detail="onItemDetail"
                @hook="onItemHook"
                @open="openResource"
              />
            </swiper-slide>
            <swiper-slide
              v-if="showImportedSlide"
              class="bookshelf-page__slide"
              :aria-hidden="bookshelf.shelfFilter !== 'recent'"
              :inert="bookshelf.shelfFilter !== 'recent'"
            >
              <BookshelfResourceList
                source="imported"
                :summary-deps="summaryDeps"
                :open-menu-key="menuKey"
                :has-continue-reading="!!continueReading || showFolderBrowseCapsule"
                :hook-spotlight-id="hookSpotlightId"
                :page-width="pageWidth"
                @actions="onItemActions"
                @detail="onItemDetail"
                @hook="onItemHook"
                @open="openResource"
              />
            </swiper-slide>
          </swiper>
          <div
            v-if="showFolderBrowseCapsule"
            class="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center px-4 pb-[calc(var(--safe-gutter)+var(--home-tab-h,var(--safe-b)))]"
          >
            <FolderBrowseCapsule
              class="pointer-events-auto"
              :name="mobileFolderBrowseName"
              @open="onOpenFolderBrowse"
              @close="onCloseFolderBrowse"
            />
          </div>
          <div
            v-else-if="continueReading"
            class="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center px-4 pb-[calc(var(--safe-gutter)+var(--home-tab-h,var(--safe-b)))]"
          >
            <ContinueReadingStrip
              class="pointer-events-auto"
              :summary-deps="summaryDeps"
              :pick="continueReading"
              @open="onContinueReading"
              @detail="onContinueReadingDetail"
              @close="onCloseContinueReading"
            />
          </div>
          <div
            v-else-if="showContinueReadingDismissHint && !bookshelf.isMobileFolderBrowse && !bookshelf.isShelfSearchOpen"
            class="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center px-4 pb-[calc(var(--safe-gutter)+var(--home-tab-h,var(--safe-b)))]"
          >
            <p
              class="max-w-[min(28rem,100%)] rounded-full border border-border bg-popover/95 px-4 py-2 text-center text-xs text-muted-foreground shadow-[0_8px_24px_rgba(0,0,0,0.14)] backdrop-blur-sm"
              data-id="bookshelf-continue-reading-dismiss-hint"
              role="status"
            >
              {{
                t(
                  'bookshelf.continueReadingDismissHint',
                  'Hidden. You can turn it back on in Bookshelf → More → Settings.',
                )
              }}
            </p>
          </div>
          <ResourceItemMorePopover
            :resource="menuResource"
            :anchor="menuAnchor"
            @close="closeMoreMenu"
            @detail="onMenuDetail"
            @edit="onMenuEdit"
            @move="onMenuMove"
            @delete="onMenuDelete"
            @confirm-no-sync="onMenuConfirmNoSync"
          />
          <BookshelfBatchBar
            v-if="bookshelf.isEditing"
            @move="onBatchMove"
            @delete="onBatchDelete"
          />
          <BatchMoveDialog
            :open="isMoveDialogOpen"
            :sheet="pageWidth > 0 && !canShowInlineTree"
            :resources="moveResources ?? undefined"
            @close="closeMoveDialog"
          />
          <BatchDeleteDialog
            :open="isBatchDeleteOpen"
            @close="isBatchDeleteOpen = false"
          />
          <DeleteResourceDialog
            :resource="deleteResourceTarget"
            @close="deleteResourceTarget = null"
          />
          <StopSyncDialog
            :resources="stopSyncResources"
            @close="stopSyncResources = []"
            @confirm="onConfirmStopSync"
          />
          <FolderDrawer v-if="isFolderDrawerVisible" />
          <ResourceActionSheet
            v-if="sheetResource"
            :visible="!isMobileDetailOpen"
            :resource="sheetResource"
            @close="sheetResource = null"
            @detail="onSheetDetail"
            @edit="onSheetEdit"
            @move="onSheetMove"
            @delete="onSheetDelete"
            @confirm-no-sync="onSheetConfirmNoSync"
          />
        </div>
      </div>
      <PanelResizer
        v-if="detailResource && isDetailDocked"
        @pointerdown="beginResourceDetailResize"
      />
      <Transition name="pop-overlay">
        <ResourceDetailSidebar
          v-if="detailResource && isDetailFloating && canDockDetail"
          :summary-deps="summaryDeps"
          :resource="detailResource"
          floating
          show-pin
          :width="resourceDetailWidth"
          @close="closeDetail"
          @back="closeDetail"
          @open="detailResource && openResource(detailResource)"
          @edit="onDetailTitleEdit"
          @move="onDetailMove"
          @edit-detail="onDetailEdit"
          @delete="onDetailDelete"
          @confirm-no-sync="onDetailConfirmNoSync"
        />
      </Transition>
      <ResourceDetailSidebar
        v-if="detailResource && !(isDetailFloating && canDockDetail)"
        :summary-deps="summaryDeps"
        :resource="detailResource"
        :floating="isDetailFloating"
        :show-pin="canDockDetail"
        :width="resourceDetailWidth"
        @close="isMobileDetailOpen ? closeDetailStack() : closeDetail()"
        @back="closeDetail"
        @open="detailResource && openResource(detailResource)"
        @edit="onDetailTitleEdit"
        @move="onDetailMove"
        @edit-detail="onDetailEdit"
        @delete="onDetailDelete"
        @confirm-no-sync="onDetailConfirmNoSync"
      />
      <EditResourceDialog
        :resource="editResource"
        @close="editResource = null"
      />
      <EditResourceDetailDialog
        :resource="detailResource ?? null"
        :edit-type="detailEditType"
        @close="detailEditType = null"
      />
    </div>
    <ResumeHookViewer
      :hook="hookViewerItem ?? null"
      @close="closeHookViewer"
      @continue="continueFromHook"
    />
    <AutoEnrichSettingsDialog
      :open="isAutoEnrichSettingsOpen"
      :summary-deps="summaryDeps"
      :reply-language-deps="autoEnrichDeps.replyLanguageDeps"
      @close="bookshelf.closeAutoEnrichSettings()"
    />
    <ImportPanel />
    <AppModal
      :open="Boolean(bookshelf.externalShelfOffer)"
      overlay-id="bookshelf-external-shelf-offer"
      panel-class="w-[min(320px,100%)]"
      :close-on-backdrop="!bookshelf.isAddingExternalToShelf"
      @close="bookshelf.declineExternalShelfOffer(shelfPorts())"
    >
      <h2 class="mb-3 pe-8 text-sm font-medium">
        {{ t('bookshelf.addOpenedBookTitle', 'Add this book to your shelf?') }}
      </h2>
      <p class="mb-5 text-sm leading-relaxed text-muted-foreground">
        {{
          t(
            'bookshelf.addOpenedBookMessage',
            '“{fileName}” will be copied into the app so you can continue from the shelf.',
            {
              fileName:
                heldExternalOffer?.fileName ||
                t('bookshelf.addOpenedBookFallbackName', 'This book'),
            },
          )
        }}
      </p>
      <div class="flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          data-id="bookshelf-external-shelf-offer-decline"
          :disabled="bookshelf.isAddingExternalToShelf"
          @click="bookshelf.declineExternalShelfOffer(shelfPorts())"
        >
          {{ t('bookshelf.addOpenedBookDecline', 'Not now') }}
        </Button>
        <Button
          type="button"
          size="sm"
          data-id="bookshelf-external-shelf-offer-confirm"
          :disabled="bookshelf.isAddingExternalToShelf"
          @click="bookshelf.acceptExternalShelfOffer(shelfPorts())"
        >
          <LoaderCircle
            v-if="bookshelf.isAddingExternalToShelf"
            class="size-4 animate-spin"
          />
          {{
            bookshelf.isAddingExternalToShelf
              ? t('bookshelf.addingOpenedBook', 'Adding…')
              : t('bookshelf.addOpenedBookConfirm', 'Add to shelf')
          }}
        </Button>
      </div>
    </AppModal>
  </div>
</template>

<style scoped>
.bookshelf-page__swiper {
  width: 100%;
  height: 100%;
}

.bookshelf-page__swiper :deep(.swiper-wrapper),
.bookshelf-page__swiper :deep(.swiper-slide) {
  height: 100%;
}

.bookshelf-page__slide {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.bookshelf-folder-track.is-overlay {
  position: absolute;
  z-index: 20;
  inset-block: 0;
  inset-inline-start: 0;
}

.bookshelf-folder-track.is-offscreen {
  transform: translateX(-100%);
}

.bookshelf-shelf.is-shifted {
  transform: translateX(var(--folder-track-width));
}

.bookshelf-folder-track.is-motion,
.bookshelf-shelf.is-motion {
  transition: transform var(--folder-tree-slide-ms) cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}

[dir='rtl'] .bookshelf-folder-track.is-offscreen {
  transform: translateX(100%);
}

[dir='rtl'] .bookshelf-shelf.is-shifted {
  transform: translateX(calc(var(--folder-track-width) * -1));
}

@media (prefers-reduced-motion: reduce) {
  .bookshelf-folder-track.is-motion,
  .bookshelf-shelf.is-motion {
    transition: none;
    will-change: auto;
  }
}
</style>
