<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { getSafeViewportRect, resolveOverlayRoot, useDismissOnOutside } from '@/composables'
import {
  pickResourceMoreButton,
  placeResourceMenu,
  type MenuAnchorBox,
  type MenuFrame,
} from '@/bookshelf/placeResourceMenu'
import ResourceItemMenu from './ResourceItemMenu.vue'
import type { BookshelfItem } from '@/bookshelf/types'

const MENU_GAP = 6
const VIEWPORT_PAD = 8
const FALLBACK_WIDTH = 208

const props = defineProps<{
  resource: BookshelfItem | null
  anchor: DOMRect | null
}>()

const emit = defineEmits<{
  close: []
  detail: []
  edit: []
  move: []
  delete: []
  confirmNoSync: []
}>()

const panelRef = ref<HTMLElement | null>(null)
const heldResource = ref<BookshelfItem | null>(null)
const heldAnchor = ref<DOMRect | null>(null)
const placedTop = ref(0)
const placedLeft = ref(0)
const openAbove = ref(false)
const menuMaxWidth = ref<number | undefined>(undefined)
const menuMaxHeight = ref<number | undefined>(undefined)
let resizeObserver: ResizeObserver | undefined
let viewportListening = false

const open = computed(() => props.resource != null && props.anchor != null)

const visibleFrame = (): MenuFrame => {
  const safe = getSafeViewportRect(VIEWPORT_PAD)
  const viewport = window.visualViewport
  if (!viewport) {
    return { left: safe.left, top: safe.top, right: safe.right, bottom: safe.bottom }
  }
  const leftInset = Math.max(VIEWPORT_PAD, safe.insets.left)
  const rightInset = Math.max(VIEWPORT_PAD, safe.insets.right)
  const topInset = Math.max(VIEWPORT_PAD, safe.insets.top)
  const bottomInset = Math.max(VIEWPORT_PAD, safe.insets.bottom)
  return {
    left: viewport.offsetLeft + leftInset,
    top: viewport.offsetTop + topInset,
    right: viewport.offsetLeft + viewport.width - rightInset,
    bottom: viewport.offsetTop + viewport.height - bottomInset,
  }
}

const toFixedBox = (rect: DOMRect): MenuAnchorBox => {
  const viewport = window.visualViewport
  const offsetLeft = viewport?.offsetLeft ?? 0
  const offsetTop = viewport?.offsetTop ?? 0
  return {
    left: rect.left + offsetLeft,
    right: rect.right + offsetLeft,
    top: rect.top + offsetTop,
    bottom: rect.bottom + offsetTop,
  }
}

const findMoreButton = () => {
  const resource = heldResource.value
  if (!resource) {
    return null
  }
  const buttons = document.querySelectorAll<HTMLElement>(
    `[data-id="resource-more-${resource.id}"]`,
  )
  return pickResourceMoreButton(Array.from(buttons), heldAnchor.value)
}

const readAnchor = () => {
  const rect = findMoreButton()?.getBoundingClientRect()
  if (rect && rect.width > 0 && rect.height > 0) {
    return rect
  }
  return heldAnchor.value
}

const measuredHeight = (panel: HTMLElement) => {
  if (menuMaxHeight.value == null) {
    return panel.offsetHeight
  }
  const border = Math.max(0, panel.offsetHeight - panel.clientHeight)
  return panel.scrollHeight + border
}

const place = () => {
  const anchor = readAnchor()
  if (!anchor) {
    return
  }
  const panel = panelRef.value
  const width = panel && panel.offsetWidth > 0 ? panel.offsetWidth : FALLBACK_WIDTH
  const height = panel ? measuredHeight(panel) : 0
  const placed = placeResourceMenu(toFixedBox(anchor), { width, height }, visibleFrame(), MENU_GAP)
  placedLeft.value = placed.left
  placedTop.value = placed.top
  openAbove.value = placed.openAbove
  menuMaxWidth.value = placed.maxWidth
  menuMaxHeight.value = placed.maxHeight
}

useDismissOnOutside({
  isOpen: open,
  getRoots: () => [panelRef.value, findMoreButton()],
  onDismiss: () => emit('close'),
  swallowFollowingClick: true,
})

const onKeydown = (event: KeyboardEvent) => {
  if (!open.value || event.key !== 'Escape') {
    return
  }
  event.preventDefault()
  emit('close')
}

const onViewportChange = () => {
  place()
}

const attachViewport = () => {
  if (viewportListening) {
    return
  }
  viewportListening = true
  window.visualViewport?.addEventListener('resize', onViewportChange)
  window.visualViewport?.addEventListener('scroll', onViewportChange)
}

const detachViewport = () => {
  if (!viewportListening) {
    return
  }
  viewportListening = false
  window.visualViewport?.removeEventListener('resize', onViewportChange)
  window.visualViewport?.removeEventListener('scroll', onViewportChange)
}

const observePanel = () => {
  resizeObserver?.disconnect()
  const panel = panelRef.value
  if (!panel || typeof ResizeObserver === 'undefined') {
    return
  }
  resizeObserver = new ResizeObserver(() => {
    place()
  })
  resizeObserver.observe(panel)
}

watch(
  () => [props.resource, props.anchor] as const,
  async ([resource, anchor]) => {
    if (!resource || !anchor) {
      return
    }
    heldResource.value = resource
    heldAnchor.value = anchor
    openAbove.value = false
    menuMaxHeight.value = undefined
    place()
    await nextTick()
    place()
  },
  { immediate: true },
)

watch(open, async (isOpen) => {
  if (!isOpen) {
    detachViewport()
    return
  }
  await nextTick()
  place()
  await nextTick()
  place()
  observePanel()
  attachViewport()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  resizeObserver?.disconnect()
  detachViewport()
})

window.addEventListener('keydown', onKeydown)
</script>

<template>
  <Teleport :to="resolveOverlayRoot()">
    <Transition name="pop-scale">
      <div
        v-if="open && heldResource"
        ref="panelRef"
        class="pop-scale fixed z-50 w-52 rounded-md border bg-popover p-3 text-popover-foreground shadow-md"
        :class="[
          openAbove ? 'pop-origin-bottom-end' : 'pop-origin-top-end',
          menuMaxHeight != null ? 'overflow-y-auto' : '',
        ]"
        data-id="resource-item-more-popover"
        :style="{
          top: `${placedTop}px`,
          left: `${placedLeft}px`,
          maxWidth: menuMaxWidth != null ? `${menuMaxWidth}px` : undefined,
          maxHeight: menuMaxHeight != null ? `${menuMaxHeight}px` : undefined,
        }"
        @click.stop
        @pointerdown.stop
      >
        <ResourceItemMenu
          :resource="heldResource"
          layout="menu"
          @close="emit('close')"
          @detail="emit('detail')"
          @edit="emit('edit')"
          @move="emit('move')"
          @delete="emit('delete')"
          @confirm-no-sync="emit('confirmNoSync')"
        />
      </div>
    </Transition>
  </Teleport>
</template>
