<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronDown, ChevronRight, FolderPlus, MoreHorizontal, Pencil, Plus, Trash2, X } from '@lucide/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { Button } from '@/components/ui/button'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { resolveOverlayRoot, useDismissOnOutside, useHistoryLayer } from '@/composables'
import { SMALL_SCROLLBAR_CLASS, THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { useLocale } from '@/i18n'
import { ALL_FOLDER_ID, UNCATEGORIZED_FOLDER_ID } from './types'
import {
  buildFolderTree,
  canDropFolder,
  countMatchingBooksByFolder,
  type FolderDropPosition,
  type FolderTreeNode,
} from './folderTree'
import BookshelfLoadingHint from './BookshelfLoadingHint.vue'
import DeleteFolderDialog from './DeleteFolderDialog.vue'
import { useBookshelfStore } from './useBookshelfStore'

type FolderForm = {
  mode: 'create' | 'rename'
  parentId: string | null
  folderId?: string
  name: string
}

type VisibleFolderRow = {
  node: FolderTreeNode
  depth: number
}

type FolderDropHint = {
  targetId: string
  position: FolderDropPosition
}

const FOLDER_DROP_EDGE_RATIO = 0.28
const FOLDER_DRAG_THRESHOLD_PX = 6
const FOLDER_SWIPE_LOCK_PX = 10
const FOLDER_SWIPE_FALLBACK_PX = 78
const FOLDER_SWIPE_EASE_MS = 200

type FolderRowGesture = {
  pointerId: number
  pointerType: string
  folderId: string
  node: FolderTreeNode
  startX: number
  startY: number
  originOffset: number
  maxOffset: number
  mode: 'pending' | 'swipe' | 'scroll'
  row: HTMLElement
}

type FolderDragSession = {
  pointerId: number
  pointerType: string
  sourceId: string
  startX: number
  startY: number
  offsetX: number
  offsetY: number
  width: number
  label: string
  active: boolean
  captureEl: HTMLElement | null
}

const props = withDefaults(
  defineProps<{
    enableDragReorder?: boolean
    hideChrome?: boolean
    hideFormHandle?: boolean
    variant?: 'browse' | 'pick'
  }>(),
  {
    enableDragReorder: true,
    hideChrome: false,
    hideFormHandle: false,
    variant: 'browse',
  },
)

const emit = defineEmits<{
  choose: [folderId: string]
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const rootRef = ref<HTMLElement | null>(null)
const locatedFolderId = ref('')
const openMenuId = ref('')
const folderForm = ref<FolderForm | null>(null)
const folderNameInputRef = ref<HTMLInputElement | null>(null)
const focusFolderName = () => {
  const input = folderNameInputRef.value
  if (!input) {
    return
  }
  input.focus({ preventScroll: true })
  if (folderForm.value?.mode === 'rename') {
    input.select()
  }
}
const pendingDeleteId = ref('')
const draggingId = ref('')
const dropHint = ref<FolderDropHint | null>(null)
const ghostStyle = ref<{ top: string; left: string; width: string } | null>(null)
const ghostLabel = ref('')
let dragSession: FolderDragSession | null = null
let rowGesture: FolderRowGesture | null = null
let suppressFolderClick = false
const hoverMedia = typeof window !== 'undefined' ? window.matchMedia('(hover: hover)') : null
const canHover = ref(hoverMedia?.matches ?? true)
const swipedFolderId = ref('')
const swipeOffset = ref(0)
const swipeWidth = ref(FOLDER_SWIPE_FALLBACK_PX)
const swipeDragging = ref(false)

const onHoverMediaChange = (event: MediaQueryListEvent) => {
  canHover.value = event.matches
  if (event.matches) {
    swipedFolderId.value = ''
    swipeOffset.value = 0
    swipeDragging.value = false
  }
}

onMounted(() => {
  hoverMedia?.addEventListener('change', onHoverMediaChange)
})

const folderName = (node: FolderTreeNode) => {
  if (node.id === UNCATEGORIZED_FOLDER_ID) {
    return t('bookshelf.folderUncategorized', 'Uncategorized')
  }
  return node.name
}

const hasUserFolders = computed(() => bookshelf.folders.length > 0)
const hasNestedFolders = computed(() =>
  bookshelf.folders.some((folder) => folder.parentId),
)

const displayTree = computed(() => {
  if (props.variant !== 'pick') {
    return bookshelf.folderTree
  }
  const counts = countMatchingBooksByFolder(bookshelf.resources)
  const tree = buildFolderTree(bookshelf.folders, counts, false)
  if (tree.some((node) => node.id === UNCATEGORIZED_FOLDER_ID)) {
    return tree
  }
  return [
    {
      id: UNCATEGORIZED_FOLDER_ID,
      name: '',
      count: counts.get(UNCATEGORIZED_FOLDER_ID) ?? 0,
      depth: 0,
      isVirtual: true,
      children: [],
    },
    ...tree,
  ]
})

const visibleRows = computed(() => {
  const rows: VisibleFolderRow[] = []
  const walk = (nodes: FolderTreeNode[], depth: number) => {
    for (const node of nodes) {
      rows.push({ node, depth })
      if (node.children.length > 0 && bookshelf.isFolderExpanded(node.id)) {
        walk(node.children, depth + 1)
      }
    }
  }
  walk(displayTree.value, 0)
  return rows
})

const createParentId = computed(() => {
  const id = bookshelf.resolvedFolderId
  if (id === ALL_FOLDER_ID || id === UNCATEGORIZED_FOLDER_ID) {
    return null
  }
  return id
})

const closeFolderMenu = () => {
  openMenuId.value = ''
}

const isFolderMenuOpen = computed(() => !!openMenuId.value)

useHistoryLayer(isFolderMenuOpen, closeFolderMenu)
useHistoryLayer(
  () => folderForm.value != null,
  () => {
    folderForm.value = null
  },
)
useHistoryLayer(
  () => pendingDeleteId.value !== '',
  () => {
    pendingDeleteId.value = ''
  },
)
useDismissOnOutside({
  isOpen: isFolderMenuOpen,
  getRoots: () => [
    document.querySelector<HTMLElement>(`[data-id="bookshelf-folder-more-${openMenuId.value}"]`),
    document.querySelector<HTMLElement>('[data-id="bookshelf-folder-more-menu"]'),
  ],
  onDismiss: closeFolderMenu,
})

const openCreate = (parentId: string | null) => {
  openFolderForm({
    mode: 'create',
    parentId,
    name: '',
  })
}

const openCreateForCurrent = () => {
  openCreate(createParentId.value)
}

const openCreateRoot = () => {
  openCreate(null)
}

const revealFolder = async (folderId: string) => {
  locatedFolderId.value = folderId
  let parentId = bookshelf.folders.find((folder) => folder.id === folderId)?.parentId ?? null
  while (parentId) {
    if (!bookshelf.isFolderExpanded(parentId)) {
      bookshelf.toggleFolderExpanded(parentId)
    }
    const parent = bookshelf.folders.find((folder) => folder.id === parentId)
    parentId = parent?.parentId ?? null
  }
  await nextTick()
  rootRef.value
    ?.querySelector<HTMLElement>(`[data-folder-row][data-folder-id="${CSS.escape(folderId)}"]`)
    ?.scrollIntoView({ block: 'nearest' })
}

const openImportIntoFolder = (folderId: string) => {
  restoreRowThen(() => {
    bookshelf.openImportPanel(folderId)
  })
}

const openRename = (node: FolderTreeNode) => {
  openFolderForm({
    mode: 'rename',
    parentId: null,
    folderId: node.id,
    name: node.name,
  })
}

const submitFolderForm = async () => {
  const form = folderForm.value
  if (!form) {
    return
  }
  const name = form.name.trim()
  if (!name) {
    return
  }
  let createdId = ''
  if (form.mode === 'rename' && form.folderId) {
    await bookshelf.renameFolder(form.folderId, name)
  } else {
    const saved = await bookshelf.createFolder(name, form.parentId)
    createdId = saved?.id ?? ''
  }
  folderForm.value = null
  if (createdId) {
    await revealFolder(createdId)
  }
}

const clearDropHint = () => {
  dropHint.value = null
}

const dropPositionAt = (
  clientY: number,
  rect: DOMRect,
  isVirtual: boolean,
): FolderDropPosition | '' => {
  const ratio = rect.height <= 0 ? 0.5 : (clientY - rect.top) / rect.height
  if (ratio < FOLDER_DROP_EDGE_RATIO) {
    return isVirtual ? '' : 'before'
  }
  if (ratio > 1 - FOLDER_DROP_EDGE_RATIO) {
    return 'after'
  }
  return 'inside'
}

const isFolderChromeTarget = (target: EventTarget | null) => {
  const el = target instanceof Element ? target : null
  return !!el?.closest(
    '[data-id^="bookshelf-folder-more-"], [data-id^="bookshelf-folder-expand-"], [data-folder-swipe-actions]',
  )
}

const isRtlDocument = () => document.documentElement.dir === 'rtl'

const dismissOpenSwipeOnly = () => {
  closeSwipe()
  suppressFolderClick = true
  const swallowClick = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
    suppressFolderClick = false
    window.removeEventListener('click', swallowClick, true)
  }
  window.addEventListener('click', swallowClick, true)
  const onPointerDone = () => {
    window.removeEventListener('pointerup', onPointerDone, true)
    window.removeEventListener('pointercancel', onPointerDone, true)
    window.setTimeout(() => {
      window.removeEventListener('click', swallowClick, true)
      suppressFolderClick = false
    }, 0)
  }
  window.addEventListener('pointerup', onPointerDone, true)
  window.addEventListener('pointercancel', onPointerDone, true)
}

const revealedSwipeOffset = (folderId: string) =>
  swipedFolderId.value === folderId ? swipeOffset.value : 0

const rowSlideStyle = (folderId: string) => {
  if (canHover.value) {
    return undefined
  }
  const revealed = revealedSwipeOffset(folderId)
  const dx = isRtlDocument() ? revealed : -revealed
  return { transform: `translate3d(${dx}px, 0, 0)` }
}

const actionButtonStyle = (folderId: string) => {
  const revealed = revealedSwipeOffset(folderId)
  const width = swipeWidth.value || FOLDER_SWIPE_FALLBACK_PX
  const progress = width > 0 ? Math.min(1, Math.max(0, revealed / width)) : 0
  return {
    opacity: 0.3 + 0.7 * progress,
    transform: `scale(${0.6 + 0.4 * progress})`,
  }
}

const swipeTransitionSuspended = ref(false)
const swipeEaseClass = (folderId: string) =>
  swipeTransitionSuspended.value || (swipeDragging.value && swipedFolderId.value === folderId)
    ? ''
    : 'transition-[transform,opacity] duration-200 ease-out'

let rowRestoreToken = 0
let swipeEpoch = 0
let menuCloseWait = 0
let menuActionQueued = false

const whenMenuClosed = (done: () => void) => {
  const token = ++menuCloseWait
  let frames = 0
  const check = () => {
    if (token !== menuCloseWait) {
      return
    }
    frames += 1
    const menu = document.querySelector('[data-id="bookshelf-folder-more-menu"]')
    if ((openMenuId.value || menu) && frames < 10) {
      requestAnimationFrame(check)
      return
    }
    done()
  }
  nextTick(() => {
    requestAnimationFrame(check)
  })
}

const resetFolderSwipeScroll = () => {
  rootRef.value?.querySelectorAll<HTMLElement>('[data-folder-swipe-clip]').forEach((clip) => {
    clip.scrollLeft = 0
    clip.scrollTop = 0
  })
  const nav = rootRef.value?.querySelector<HTMLElement>('nav')
  if (nav) {
    nav.scrollLeft = 0
  }
}

const closeSwipe = () => {
  swipeEpoch += 1
  const epoch = swipeEpoch
  swipeDragging.value = false
  swipeOffset.value = 0
  const active = document.activeElement
  if (active instanceof HTMLElement && active.closest('[data-folder-swipe-actions]')) {
    active.blur()
  }
  resetFolderSwipeScroll()
  requestAnimationFrame(() => {
    if (epoch !== swipeEpoch) {
      return
    }
    resetFolderSwipeScroll()
  })
  window.setTimeout(() => {
    if (epoch !== swipeEpoch || swipeOffset.value !== 0 || swipeDragging.value) {
      return
    }
    swipedFolderId.value = ''
    resetFolderSwipeScroll()
  }, FOLDER_SWIPE_EASE_MS)
}

const clearSwipeInstant = () => {
  swipeEpoch += 1
  swipeTransitionSuspended.value = true
  swipeDragging.value = false
  swipeOffset.value = 0
  swipedFolderId.value = ''
  const active = document.activeElement
  if (active instanceof HTMLElement && active.closest('[data-folder-swipe-actions]')) {
    active.blur()
  }
  resetFolderSwipeScroll()
  nextTick(() => {
    requestAnimationFrame(() => {
      swipeTransitionSuspended.value = false
      resetFolderSwipeScroll()
    })
  })
}

const openFolderForm = (form: FolderForm) => {
  menuActionQueued = true
  closeFolderMenu()
  whenMenuClosed(() => {
    menuActionQueued = false
    if (swipedFolderId.value !== '' || swipeOffset.value > 0) {
      clearSwipeInstant()
    }
    folderForm.value = form
  })
}

const restoreRowThen = (action: () => void) => {
  const needsRestore = swipedFolderId.value !== '' || swipeOffset.value > 0
  menuActionQueued = true
  closeFolderMenu()
  whenMenuClosed(() => {
    const run = () => {
      menuActionQueued = false
      action()
    }
    if (!needsRestore) {
      run()
      return
    }
    closeSwipe()
    const token = ++rowRestoreToken
    window.setTimeout(() => {
      if (token !== rowRestoreToken) {
        return
      }
      run()
    }, FOLDER_SWIPE_EASE_MS)
  })
}

const openDeleteFolder = (id: string) => {
  openMenuId.value = ''
  closeSwipe()
  pendingDeleteId.value = id
}

const openDeleteFolderFromMenu = (id: string) => {
  restoreRowThen(() => {
    pendingDeleteId.value = id
  })
}

const faceClass = (node: FolderTreeNode) => {
  const isOperating = swipedFolderId.value === node.id || openMenuId.value === node.id
  if (isOperating) {
    return 'folder-operating'
  }
  const isSelected = props.variant === 'browse' && bookshelf.resolvedFolderId === node.id
  const isLocated = locatedFolderId.value === node.id
  return isSelected || isLocated ? 'bg-accent' : 'bg-background hover:bg-accent/70'
}

const onFolderMenuOpen = (id: string, open: boolean) => {
  if (open) {
    openMenuId.value = id
    return
  }
  if (openMenuId.value === id) {
    closeFolderMenu()
  }
}

const isCoarseFolderPointer = (pointerType: string) =>
  pointerType === 'touch' || pointerType === 'pen'

const readTouchPoint = (event: TouchEvent, pointerId: number) => {
  const lists = [event.touches, event.changedTouches]
  for (const list of lists) {
    for (let i = 0; i < list.length; i += 1) {
      const touch = list.item(i)
      if (touch && touch.identifier === pointerId) {
        return touch
      }
    }
  }
  return event.touches.item(0) ?? event.changedTouches.item(0)
}

const detachFolderDragListeners = () => {
  window.removeEventListener('pointermove', onFolderPointerMove)
  window.removeEventListener('pointerup', onFolderPointerUp)
  window.removeEventListener('pointercancel', onFolderPointerCancel)
  window.removeEventListener('touchmove', onFolderTouchMove)
  window.removeEventListener('touchend', onFolderTouchEnd)
}

const endFolderDrag = () => {
  if (dragSession?.captureEl) {
    try {
      if (dragSession.captureEl.hasPointerCapture(dragSession.pointerId)) {
        dragSession.captureEl.releasePointerCapture(dragSession.pointerId)
      }
    } catch {
      // The row may already have been unmounted.
    }
  }
  dragSession = null
  draggingId.value = ''
  ghostStyle.value = null
  ghostLabel.value = ''
  clearDropHint()
  detachFolderDragListeners()
}

const updateGhost = (clientX: number, clientY: number) => {
  if (!dragSession) {
    return
  }
  ghostStyle.value = {
    top: `${clientY - dragSession.offsetY}px`,
    left: `${clientX - dragSession.offsetX}px`,
    width: `${dragSession.width}px`,
  }
}

const updateDropHintAt = (clientX: number, clientY: number) => {
  if (!dragSession) {
    return
  }
  const el = document.elementFromPoint(clientX, clientY)
  const row = el instanceof Element ? el.closest<HTMLElement>('[data-folder-row]') : null
  const targetId = row?.dataset.folderId ?? ''
  if (!row || !targetId) {
    clearDropHint()
    return
  }
  const position = dropPositionAt(clientY, row.getBoundingClientRect(), row.dataset.folderVirtual === 'true')
  if (!position || !canDropFolder(bookshelf.folders, dragSession.sourceId, targetId, position)) {
    clearDropHint()
    return
  }
  const current = dropHint.value
  if (current?.targetId === targetId && current.position === position) {
    return
  }
  dropHint.value = { targetId, position }
}

const activateFolderDrag = () => {
  if (!dragSession || dragSession.active) {
    return
  }
  dragSession.active = true
  suppressFolderClick = true
  draggingId.value = dragSession.sourceId
  ghostLabel.value = dragSession.label
  updateGhost(dragSession.startX, dragSession.startY)
  try {
    dragSession.captureEl?.setPointerCapture(dragSession.pointerId)
  } catch {
    // Some hosts reject capture after the browser already cancelled the pointer.
  }
}

const applyFolderDragMove = (clientX: number, clientY: number, event?: Event) => {
  if (!dragSession) {
    return
  }
  if (!dragSession.active) {
    if (Math.hypot(clientX - dragSession.startX, clientY - dragSession.startY) < FOLDER_DRAG_THRESHOLD_PX) {
      return
    }
    activateFolderDrag()
  }
  event?.preventDefault()
  updateGhost(clientX, clientY)
  updateDropHintAt(clientX, clientY)
}

const commitFolderDrag = () => {
  if (!dragSession) {
    return
  }
  const sourceId = dragSession.sourceId
  const hint = dragSession.active ? dropHint.value : null
  endFolderDrag()
  if (!hint) {
    return
  }
  void bookshelf.moveFolder(sourceId, hint.targetId, hint.position)
}

const onFolderPointerMove = (event: PointerEvent) => {
  if (!dragSession || event.pointerId !== dragSession.pointerId) {
    return
  }
  applyFolderDragMove(event.clientX, event.clientY, event)
}

const onFolderPointerUp = (event: PointerEvent) => {
  if (!dragSession || event.pointerId !== dragSession.pointerId) {
    return
  }
  commitFolderDrag()
}

const onFolderPointerCancel = (event: PointerEvent) => {
  if (!dragSession || event.pointerId !== dragSession.pointerId) {
    return
  }
  if (isCoarseFolderPointer(event.pointerType)) {
    return
  }
  endFolderDrag()
}

const onFolderTouchMove = (event: TouchEvent) => {
  if (!dragSession) {
    return
  }
  const touch = readTouchPoint(event, dragSession.pointerId)
  if (!touch) {
    return
  }
  applyFolderDragMove(touch.clientX, touch.clientY, event)
}

const onFolderTouchEnd = (event: TouchEvent) => {
  if (!dragSession) {
    return
  }
  const touch = readTouchPoint(event, dragSession.pointerId)
  if (touch) {
    applyFolderDragMove(touch.clientX, touch.clientY)
  }
  commitFolderDrag()
}

const beginDragSession = (
  pointerId: number,
  pointerType: string,
  startX: number,
  startY: number,
  clientX: number,
  clientY: number,
  node: FolderTreeNode,
  row: HTMLElement,
) => {
  if (!props.enableDragReorder || node.isVirtual) {
    return
  }
  const rect = row.getBoundingClientRect()
  const isCoarse = isCoarseFolderPointer(pointerType)
  endFolderDrag()
  dragSession = {
    pointerId,
    pointerType,
    sourceId: node.id,
    startX,
    startY,
    offsetX: clientX - rect.left,
    offsetY: clientY - rect.top,
    width: rect.width,
    label: folderName(node),
    active: false,
    captureEl: row,
  }
  if (isCoarse) {
    try {
      row.setPointerCapture(pointerId)
    } catch {
      // Capture is optional; touchmove still drives the gesture.
    }
  }
  window.addEventListener('pointermove', onFolderPointerMove, { passive: false })
  window.addEventListener('pointerup', onFolderPointerUp)
  window.addEventListener('pointercancel', onFolderPointerCancel)
  if (isCoarse) {
    window.addEventListener('touchmove', onFolderTouchMove, { passive: false })
    window.addEventListener('touchend', onFolderTouchEnd)
  }
  applyFolderDragMove(clientX, clientY)
}

const detachRowGestureListeners = () => {
  window.removeEventListener('pointermove', onRowGesturePointerMove)
  window.removeEventListener('pointerup', onRowGesturePointerUp)
  window.removeEventListener('pointercancel', onRowGesturePointerCancel)
  window.removeEventListener('touchmove', onRowGestureTouchMove)
  window.removeEventListener('touchend', onRowGestureTouchEnd)
}

const endRowGesture = () => {
  const gesture = rowGesture
  rowGesture = null
  swipeDragging.value = false
  if (gesture?.row) {
    try {
      if (gesture.row.hasPointerCapture(gesture.pointerId)) {
        gesture.row.releasePointerCapture(gesture.pointerId)
      }
    } catch {
      // The row may already have been unmounted.
    }
  }
  detachRowGestureListeners()
}

const snapSwipe = () => {
  const gesture = rowGesture
  const epoch = swipeEpoch
  const maxOffset = gesture?.maxOffset ?? (swipeWidth.value || FOLDER_SWIPE_FALLBACK_PX)
  const folderId = gesture?.folderId ?? swipedFolderId.value
  const open = swipeOffset.value > maxOffset / 2 && !!folderId
  const target = open ? maxOffset : 0
  endRowGesture()
  window.setTimeout(() => {
    suppressFolderClick = false
  }, 0)
  if (!folderId) {
    closeSwipe()
    return
  }
  swipedFolderId.value = folderId
  requestAnimationFrame(() => {
    if (epoch !== swipeEpoch || swipedFolderId.value !== folderId || swipeDragging.value) {
      return
    }
    swipeOffset.value = target
    if (open) {
      return
    }
    window.setTimeout(() => {
      if (swipedFolderId.value === folderId && swipeOffset.value === 0 && !swipeDragging.value) {
        swipedFolderId.value = ''
      }
    }, 220)
  })
}

const lockSwipe = (gesture: FolderRowGesture) => {
  gesture.mode = 'swipe'
  swipeDragging.value = true
  suppressFolderClick = true
  swipedFolderId.value = gesture.folderId
  const actions = gesture.row.querySelector<HTMLElement>('[data-folder-swipe-actions]')
  swipeWidth.value = actions?.offsetWidth || FOLDER_SWIPE_FALLBACK_PX
  gesture.maxOffset = swipeWidth.value
  swipeOffset.value = gesture.originOffset
  try {
    gesture.row.setPointerCapture(gesture.pointerId)
  } catch {
    // Capture is optional; touchmove still drives the gesture.
  }
}

const applySwipeMove = (clientX: number, clientY: number, event?: Event) => {
  const gesture = rowGesture
  if (!gesture) {
    return
  }
  const dx = clientX - gesture.startX
  const dy = clientY - gesture.startY
  if (gesture.mode === 'pending') {
    if (Math.abs(dx) < FOLDER_SWIPE_LOCK_PX && Math.abs(dy) < FOLDER_SWIPE_LOCK_PX) {
      return
    }
    if (Math.abs(dx) > Math.abs(dy)) {
      lockSwipe(gesture)
    } else if (props.enableDragReorder && isCoarseFolderPointer(gesture.pointerType)) {
      const { node, row, pointerId, pointerType, startX, startY } = gesture
      endRowGesture()
      beginDragSession(pointerId, pointerType, startX, startY, clientX, clientY, node, row)
      return
    } else {
      endRowGesture()
      return
    }
  }
  if (!rowGesture || rowGesture.mode !== 'swipe') {
    return
  }
  event?.preventDefault()
  const reveal = isRtlDocument() ? dx : -dx
  swipeOffset.value = Math.min(rowGesture.maxOffset, Math.max(0, rowGesture.originOffset + reveal))
}

const onRowGesturePointerMove = (event: PointerEvent) => {
  if (!rowGesture || event.pointerId !== rowGesture.pointerId) {
    return
  }
  applySwipeMove(event.clientX, event.clientY, event)
}

const onRowGesturePointerUp = (event: PointerEvent) => {
  if (!rowGesture || event.pointerId !== rowGesture.pointerId) {
    return
  }
  if (rowGesture.mode === 'swipe') {
    snapSwipe()
    return
  }
  const wasOpen = rowGesture.originOffset > 0
  endRowGesture()
  if (wasOpen) {
    closeSwipe()
  }
}

const onRowGesturePointerCancel = (event: PointerEvent) => {
  if (!rowGesture || event.pointerId !== rowGesture.pointerId) {
    return
  }
  if (isCoarseFolderPointer(event.pointerType)) {
    return
  }
  if (rowGesture.mode === 'swipe') {
    snapSwipe()
    return
  }
  endRowGesture()
}

const onRowGestureTouchMove = (event: TouchEvent) => {
  if (!rowGesture) {
    return
  }
  const touch = readTouchPoint(event, rowGesture.pointerId)
  if (!touch) {
    return
  }
  applySwipeMove(touch.clientX, touch.clientY, event)
}

const onRowGestureTouchEnd = (event: TouchEvent) => {
  if (!rowGesture) {
    return
  }
  const touch = readTouchPoint(event, rowGesture.pointerId)
  if (touch) {
    applySwipeMove(touch.clientX, touch.clientY)
  }
  if (!rowGesture) {
    return
  }
  if (rowGesture.mode === 'swipe') {
    snapSwipe()
    return
  }
  const wasOpen = rowGesture.originOffset > 0
  endRowGesture()
  if (wasOpen) {
    closeSwipe()
  }
}

const onRowPointerDown = (event: PointerEvent, node: FolderTreeNode) => {
  if (event.button !== 0 || isFolderChromeTarget(event.target)) {
    return
  }
  const row = event.currentTarget
  if (!(row instanceof HTMLElement)) {
    return
  }
  if (!canHover.value && swipeOffset.value > 0 && swipedFolderId.value && swipedFolderId.value !== node.id) {
    event.stopPropagation()
    dismissOpenSwipeOnly()
    return
  }
  if (node.isVirtual) {
    return
  }
  if (canHover.value) {
    if (!props.enableDragReorder) {
      return
    }
    event.stopPropagation()
    beginDragSession(
      event.pointerId,
      event.pointerType,
      event.clientX,
      event.clientY,
      event.clientX,
      event.clientY,
      node,
      row,
    )
    return
  }

  endRowGesture()
  rowGesture = {
    pointerId: event.pointerId,
    pointerType: event.pointerType,
    folderId: node.id,
    node,
    startX: event.clientX,
    startY: event.clientY,
    originOffset: swipedFolderId.value === node.id ? swipeOffset.value : 0,
    maxOffset: FOLDER_SWIPE_FALLBACK_PX,
    mode: 'pending',
    row,
  }
  event.stopPropagation()
  window.addEventListener('pointermove', onRowGesturePointerMove, { passive: false })
  window.addEventListener('pointerup', onRowGesturePointerUp)
  window.addEventListener('pointercancel', onRowGesturePointerCancel)
  if (isCoarseFolderPointer(event.pointerType)) {
    window.addEventListener('touchmove', onRowGestureTouchMove, { passive: false })
    window.addEventListener('touchend', onRowGestureTouchEnd)
  }
}

const onFolderNameClick = (event: MouseEvent, node: FolderTreeNode) => {
  if (suppressFolderClick) {
    event.preventDefault()
    event.stopPropagation()
    suppressFolderClick = false
    return
  }
  if (props.variant === 'pick') {
    emit('choose', node.id)
    return
  }
  bookshelf.setSelectedFolder(node.id)
}

const isDrop = (nodeId: string, position: FolderDropPosition) =>
  dropHint.value?.targetId === nodeId && dropHint.value.position === position

const rowClass = (node: FolderTreeNode) => [
  draggingId.value === node.id ? 'opacity-50' : '',
  isDrop(node.id, 'inside') ? 'folder-drop-inside' : '',
  isDrop(node.id, 'before') ? 'folder-drop-before' : '',
  isDrop(node.id, 'after') ? 'folder-drop-after' : '',
]

const onFolderListScroll = () => {
  if (swipeDragging.value || openMenuId.value || !swipedFolderId.value) {
    return
  }
  closeSwipe()
}

watch(openMenuId, (id) => {
  if (id || menuActionQueued || (!swipedFolderId.value && swipeOffset.value <= 0)) {
    return
  }
  whenMenuClosed(() => {
    if (menuActionQueued || openMenuId.value) {
      return
    }
    closeSwipe()
  })
})

watch(swipedFolderId, (id, _previous, onCleanup) => {
  if (!id) {
    return
  }
  const onPointerDown = (event: PointerEvent) => {
    if (openMenuId.value) {
      return
    }
    const target = event.target
    if (!(target instanceof Node)) {
      return
    }
    if (swipeOffset.value <= 0) {
      closeSwipe()
      return
    }
    const row = document.querySelector<HTMLElement>(
      `[data-folder-row][data-folder-id="${CSS.escape(id)}"]`,
    )
    if (row?.contains(target)) {
      return
    }
    const menu = document.querySelector<HTMLElement>('[data-id="bookshelf-folder-more-menu"]')
    if (menu?.contains(target)) {
      return
    }
    const otherRow = target instanceof Element ? target.closest('[data-folder-row]') : null
    if (
      otherRow
      && otherRow.getAttribute('data-folder-id') !== id
      && !isFolderChromeTarget(target)
    ) {
      return
    }
    closeSwipe()
  }
  window.addEventListener('pointerdown', onPointerDown, true)
  onCleanup(() => window.removeEventListener('pointerdown', onPointerDown, true))
})

onBeforeUnmount(() => {
  rowRestoreToken += 1
  menuCloseWait += 1
  menuActionQueued = false
  endFolderDrag()
  endRowGesture()
  hoverMedia?.removeEventListener('change', onHoverMediaChange)
})

defineExpose({
  openCreateForCurrent,
  openCreateRoot,
})
</script>

<template>
  <div
    ref="rootRef"
    class="relative flex h-full min-h-0 w-full flex-col border-e bg-background"
    :class="draggingId ? 'touch-none' : ''"
    data-id="bookshelf-folder-tree"
  >
    <div
      v-if="!hideChrome && !bookshelf.isInitialLoading"
      class="flex h-10 shrink-0 items-center justify-between gap-1 px-2 pe-1"
    >
      <span class="truncate px-1 text-xs font-medium text-muted-foreground">
        {{ t('bookshelf.folders', 'Folders') }}
      </span>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        class=" text-muted-foreground hover:bg-accent hover:text-foreground"
        data-id="bookshelf-folder-close"
        :title="t('reader.close', 'Close')"
        @click="bookshelf.dismissFolderList()"
      >
        <X class="size-4" :stroke-width="1.5" />
      </Button>
    </div>
    <nav
      class="min-h-0 flex-1 flex flex-col overflow-x-hidden overflow-y-auto px-1.5 pb-2 gap-1"
      :class="THIN_SCROLLBAR_CLASS"
      @scroll.passive="onFolderListScroll"
    >
      <BookshelfLoadingHint v-if="bookshelf.isInitialLoading" />
      <template v-else>
      <div
        v-for="row in visibleRows"
        :key="row.node.id"
        class="group relative min-w-0 select-none [-webkit-user-drag:none] [-webkit-touch-callout:none]"
        :class="[
          rowClass(row.node),
          enableDragReorder && !row.node.isVirtual
            ? (draggingId ? 'cursor-grabbing touch-none' : 'cursor-grab touch-none')
            : (!canHover && !row.node.isVirtual ? 'touch-pan-y' : ''),
        ]"
        :style="{ paddingInlineStart: `${row.depth * 12}px` }"
        data-folder-row
        :data-folder-id="row.node.id"
        :data-folder-virtual="row.node.isVirtual ? 'true' : 'false'"
        @pointerdown="onRowPointerDown($event, row.node)"
        @contextmenu.prevent
      >
        <PopoverRoot
          v-if="!row.node.isVirtual"
          :open="openMenuId === row.node.id"
          @update:open="onFolderMenuOpen(row.node.id, $event)"
        >
          <div
            class="min-w-0 w-full"
            :class="canHover ? '' : 'overflow-clip'"
            data-folder-swipe-clip
          >
            <div
              class="flex w-full min-w-0 items-center"
              :class="swipeEaseClass(row.node.id)"
              :style="rowSlideStyle(row.node.id)"
            >
          <div
            class="relative z-10 flex min-h-8 w-full min-w-0 shrink-0 grow-0 basis-full items-center gap-0.5 rounded-md"
            :class="faceClass(row.node)"
          >
        <button
          v-if="hasNestedFolders && row.node.children.length > 0"
          class="flex size-6 shrink-0 items-center justify-center text-muted-foreground"
          type="button"
          :data-id="`bookshelf-folder-expand-${row.node.id}`"
          @click="bookshelf.toggleFolderExpanded(row.node.id)"
          @pointerdown.stop
        >
          <ChevronDown
            v-if="bookshelf.isFolderExpanded(row.node.id)"
            class="size-3.5"
          />
          <ChevronRight
            v-else
            class="size-3.5 rtl:-scale-x-100"
          />
        </button>
        <span
          v-else-if="hasNestedFolders"
          class="size-6 shrink-0"
        />
        <button
          class="flex min-w-0 flex-1 items-center gap-1 py-1.5 ps-2 pe-2 text-start text-sm leading-5"
          type="button"
          :class="[{'ps-0': hasNestedFolders}]"
          :data-id="`bookshelf-folder-${row.node.id}`"
          @click="onFolderNameClick($event, row.node)"
        >
          <span
            class="min-w-0 flex-1 truncate"
            :class="row.node.count === 0 ? 'text-muted-foreground' : ''"
          >{{ folderName(row.node) }}</span>
        </button>
        <div class="relative flex min-h-6 min-w-8 shrink-0 items-center justify-end gap-0.5 pe-2">
          <span
            class="tabular-nums text-xs text-muted-foreground"
            :class="
              row.node.isVirtual
                ? ''
                : openMenuId === row.node.id
                  ? '[@media(hover:hover)]:invisible'
                  : '[@media(hover:hover)]:group-hover:invisible'
            "
          >
            {{ row.node.count }}
          </span>
          <PopoverTrigger
            v-if="canHover"
            as-child
          >
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              class="text-muted-foreground hover:bg-accent hover:text-foreground [@media(hover:hover)]:absolute [@media(hover:hover)]:end-0 [@media(hover:hover)]:top-1/2 [@media(hover:hover)]:-translate-y-1/2 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:group-hover:pointer-events-auto [@media(hover:hover)]:group-hover:opacity-100"
              :class="openMenuId === row.node.id ? '[@media(hover:hover)]:pointer-events-auto [@media(hover:hover)]:opacity-100' : ''"
              :data-id="`bookshelf-folder-more-${row.node.id}`"
              @pointerdown.stop
            >
              <MoreHorizontal class="size-4" />
            </Button>
          </PopoverTrigger>
        </div>
          </div>
              <div
                v-if="!canHover"
                class="flex shrink-0 items-center gap-1.5 ps-2"
                :class="swipedFolderId === row.node.id && swipeOffset > 0 ? '' : 'pointer-events-none'"
                data-folder-swipe-actions
                @pointerdown.stop
              >
                <button
                  class="flex size-8 shrink-0 items-center justify-center rounded-full bg-destructive text-destructive-foreground"
                  :class="swipeEaseClass(row.node.id)"
                  :style="actionButtonStyle(row.node.id)"
                  type="button"
                  :title="t('bookshelf.delete', 'Delete')"
                  :data-id="`bookshelf-folder-swipe-delete-${row.node.id}`"
                  @click="openDeleteFolder(row.node.id)"
                >
                  <Trash2 class="size-4" />
                </button>
                <PopoverTrigger as-child>
                  <button
                    class="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground"
                    :class="swipeEaseClass(row.node.id)"
                    :style="actionButtonStyle(row.node.id)"
                    type="button"
                    :title="t('bookshelf.more', 'More')"
                    :data-id="`bookshelf-folder-more-${row.node.id}`"
                  >
                    <MoreHorizontal class="size-4" />
                  </button>
                </PopoverTrigger>
              </div>
            </div>
          </div>
          <PopoverPortal>
            <PopoverContent
              align="end"
              :side-offset="4"
              class="z-50 w-44 rounded-md border bg-popover p-3 flex flex-col gap-1 text-popover-foreground shadow-md"
              data-id="bookshelf-folder-more-menu"
            >
              <template v-if="variant !== 'pick'">
                <button
                  class="flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-sm hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
                  type="button"
                  :data-id="`bookshelf-folder-import-${row.node.id}`"
                  :disabled="bookshelf.isImporting"
                  @click="openImportIntoFolder(row.node.id)"
                >
                  <Plus class="size-3.5 text-muted-foreground" />
                  {{ t('bookshelf.import', 'Import') }}
                </button>
                <div
                  class="my-1 h-px bg-border"
                  role="separator"
                />
              </template>
              <button
                class="flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-sm hover:bg-accent"
                type="button"
                @click="openCreate(row.node.id)"
              >
                <FolderPlus class="size-3.5 text-muted-foreground" />
                {{ t('bookshelf.newSubfolder', 'New subfolder') }}
              </button>
              <button
                class="flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-sm hover:bg-accent"
                type="button"
                @click="openRename(row.node)"
              >
                <Pencil class="size-3.5 text-muted-foreground" />
                {{ t('bookshelf.renameFolder', 'Rename') }}
              </button>
              <button
                class="flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-sm text-destructive hover:bg-accent"
                type="button"
                :data-id="`bookshelf-folder-delete-${row.node.id}`"
                @click="openDeleteFolderFromMenu(row.node.id)"
              >
                <Trash2 class="size-3.5" />
                {{ t('bookshelf.deleteFolder', 'Delete') }}
              </button>
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
        <div
          v-else
          class="relative z-10 flex min-h-8 w-full items-center gap-0.5 rounded-md"
          :class="faceClass(row.node)"
        >
          <button
            v-if="hasNestedFolders && row.node.children.length > 0"
            class="flex size-6 shrink-0 items-center justify-center text-muted-foreground"
            type="button"
            :data-id="`bookshelf-folder-expand-${row.node.id}`"
            @click="bookshelf.toggleFolderExpanded(row.node.id)"
            @pointerdown.stop
          >
            <ChevronDown
              v-if="bookshelf.isFolderExpanded(row.node.id)"
              class="size-3.5"
            />
            <ChevronRight
              v-else
              class="size-3.5 rtl:-scale-x-100"
            />
          </button>
          <span
            v-else-if="hasNestedFolders"
            class="size-6 shrink-0"
          />
          <button
            class="flex min-w-0 flex-1 items-center gap-1 py-1.5 ps-2 pe-2 text-start text-sm leading-5"
            type="button"
            :class="[{ 'ps-0': hasNestedFolders }]"
            :data-id="`bookshelf-folder-${row.node.id}`"
            @click="onFolderNameClick($event, row.node)"
          >
            <span
              class="min-w-0 flex-1 truncate"
              :class="row.node.count === 0 ? 'text-muted-foreground' : ''"
            >{{ folderName(row.node) }}</span>
          </button>
          <div class="relative flex min-h-6 min-w-8 shrink-0 items-center justify-end pe-2">
            <span class="tabular-nums text-xs text-muted-foreground">{{ row.node.count }}</span>
          </div>
        </div>
      </div>
      <div
        v-if="!hasUserFolders"
        class="flex flex-col items-center justify-center px-3 py-8 text-center"
        data-id="bookshelf-folder-empty"
      >
        <p class="text-sm text-muted-foreground">
          {{ t('bookshelf.folderEmptyHint', 'No folders yet') }}
        </p>
      </div>
      </template>
    </nav>
    <div
      v-if="variant !== 'pick' && !bookshelf.isInitialLoading"
      class="shrink-0 border-t px-3 py-2"
    >
      <button
        class="flex w-full items-center justify-center gap-2 rounded-md bg-background px-2 py-2 text-sm hover:bg-accent/70"
        type="button"
        data-id="bookshelf-new-folder"
        @click="openCreateRoot"
      >
        <Plus class="size-4 shrink-0 text-muted-foreground" />
        {{ t('bookshelf.newFolder', 'New folder') }}
      </button>
    </div>
    <DeleteFolderDialog
      :folder-id="pendingDeleteId"
      @close="pendingDeleteId = ''"
    />
    <BottomSheet
      v-if="folderForm"
      overlay-class="z-50"
      overlay-id="bookshelf-folder-form"
      backdrop-id="bookshelf-folder-form-backdrop"
      panel-id="bookshelf-folder-form-panel"
      panel-class="bg-popover px-3 text-popover-foreground"
      :hide-handle="hideFormHandle"
      @close="folderForm = null"
      @entered="focusFolderName"
    >
      <form
        :class="hideFormHandle ? 'pt-3' : ''"
        @submit.prevent="submitFolderForm"
      >
        <p class="mb-2 text-sm font-medium">
          {{
            folderForm.mode === 'rename'
              ? t('bookshelf.renameFolder', 'Rename')
              : t('bookshelf.newFolder', 'New folder')
          }}
        </p>
        <input
          ref="folderNameInputRef"
          v-model="folderForm.name"
          class="mb-3 h-8 w-full rounded-md border bg-background px-2 text-sm outline-none"
          type="text"
          data-id="bookshelf-folder-name"
          :placeholder="t('bookshelf.folderNamePlaceholder', 'Folder name')"
        >
        <div class="flex justify-end gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            @click="folderForm = null"
          >
            {{ t('bookshelf.cancel', 'Cancel') }}
          </Button>
          <Button
            type="submit"
            size="sm"
            data-id="bookshelf-folder-form-confirm"
          >
            {{ t('reader.confirm', 'Confirm') }}
          </Button>
        </div>
      </form>
    </BottomSheet>
    <Teleport :to="resolveOverlayRoot()">
      <div
        v-if="ghostStyle"
        class="pointer-events-none fixed z-50 truncate rounded-md border bg-popover px-2 py-1 text-sm text-popover-foreground shadow-md"
        data-id="bookshelf-folder-drag-ghost"
        :style="ghostStyle"
      >
        {{ ghostLabel }}
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.folder-drop-before::before,
.folder-drop-after::after {
  content: '';
  position: absolute;
  inset-inline: 0.5rem;
  height: 2px;
  border-radius: 1px;
  background-color: var(--primary);
  pointer-events: none;
}

.folder-drop-before::before {
  top: 0;
}

.folder-drop-after::after {
  bottom: 0;
}

.folder-drop-inside {
  box-shadow: inset 0 0 0 1px var(--primary);
}

.folder-operating {
  background-color: color-mix(in srgb, var(--foreground) 5%, var(--accent));
}
</style>
