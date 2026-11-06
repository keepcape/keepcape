<script setup lang="ts">
import { EventNames, type PageChangeOptions, type Reader } from '@foxycape/core/kernal'
import { ChevronsUpDown } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import {
  findReaderRoot,
  popFromTriggerClass,
  positionOverlayMenu,
  readCompactBottomReserve,
  useDismissOnOutside,
  useHistoryLayer,
  useReaderDismissMask,
} from '@/composables'
import { useLocale } from '@/i18n'
import { resolveElementTextDirection } from '@/components/reader-chrome/textDirection'
import { isPdfRenderer } from '@/mediaTypes/pdf/isPdfRenderer'

const props = withDefaults(
  defineProps<{
    reader: Reader
    variant?: 'toolbar' | 'compact'
  }>(),
  { variant: 'toolbar' },
)

const isCompact = computed(() => props.variant === 'compact')

const { t } = useLocale()
const currentPage = ref(1)
const numberOfPages = ref(1)
const open = ref(false)
const panelRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLElement | null>(null)
const panelStyle = ref<Record<string, string>>({})
const panelAbove = ref(false)
const rootEl = computed(() => findReaderRoot(triggerRef.value))
const triggerDir = computed(() => resolveElementTextDirection(triggerRef.value))

const pageNumbers = computed(() =>
  Array.from({ length: Math.max(numberOfPages.value, 0) }, (_, i) => i + 1),
)

const getPdfRenderer = () => {
  const renderer = props.reader.getRenderer()
  return isPdfRenderer(renderer) ? renderer : undefined
}

const syncFromRenderer = () => {
  const renderer = getPdfRenderer()
  if (!renderer) {
    return
  }
  numberOfPages.value = renderer.numberOfPages || 1
  currentPage.value = renderer.currentPage || 1
}

const gotoPage = async (page: number) => {
  const renderer = getPdfRenderer()
  if (!renderer?.pagingNavigator) {
    return
  }
  if (page < 1 || page > numberOfPages.value) {
    return
  }
  const doc = renderer.getDocuments()?.[0]
  if (!doc) {
    return
  }
  await renderer.pagingNavigator.gotoPage(doc, page, { trigger: 'user', triggerType: 'mouse' })
  currentPage.value = page
  open.value = false
}

const positionPanel = () => {
  const trigger = triggerRef.value
  const root = rootEl.value
  if (!trigger || !root) {
    return
  }
  const rect = trigger.getBoundingClientRect()
  const rootRect = root.getBoundingClientRect()
  const width = Math.min(360, Math.max(root.clientWidth - 16, 0))
  let left = rect.left + rect.width / 2 - width / 2 - rootRect.left + root.scrollLeft
  left = Math.max(8, Math.min(left, root.clientWidth - width - 8))
  const placed = positionOverlayMenu({
    trigger,
    root,
    menuHeight: panelRef.value?.offsetHeight,
    gap: 6,
    maxHeight: 300,
    preferAbove: isCompact.value,
    bottomReserve: isCompact.value ? readCompactBottomReserve(root) : 0,
  })
  panelAbove.value = placed.openAbove
  panelStyle.value = {
    position: 'absolute',
    top: placed.top,
    left: `${left}px`,
    width: `${width}px`,
    maxHeight: placed.maxHeight,
    zIndex: isCompact.value ? '80' : '50',
  }
}

const toggleOpen = async () => {
  open.value = !open.value
  if (!open.value) {
    return
  }
  await nextTick()
  positionPanel()
  await nextTick()
  positionPanel()
  const current = panelRef.value?.querySelector('[data-current-page]') as HTMLElement | null
  current?.scrollIntoView({ block: 'nearest' })
}

useHistoryLayer(open, () => {
  open.value = false
})

const closePanel = () => {
  open.value = false
}

useReaderDismissMask(open, closePanel)

useDismissOnOutside({
  isOpen: open,
  getRoots: () => [triggerRef.value, panelRef.value],
  onDismiss: closePanel,
})

const onPageChange = ({ pageNumber }: PageChangeOptions) => {
  if (pageNumber) {
    currentPage.value = pageNumber
  }
  syncFromRenderer()
}

let unbind: (() => void) | undefined

const bindReader = () => {
  unbind?.()
  syncFromRenderer()
  const events = props.reader.events
  if (!events) {
    return
  }
  events.on(EventNames.PageChange, onPageChange)
  events.on(EventNames.PdfPagesInit, syncFromRenderer)
  unbind = () => {
    events.off(EventNames.PageChange, onPageChange)
    events.off(EventNames.PdfPagesInit, syncFromRenderer)
  }
}

onMounted(() => {
  bindReader()
  window.addEventListener('resize', positionPanel)
})

onBeforeUnmount(() => {
  unbind?.()
  window.removeEventListener('resize', positionPanel)
})

watch(
  () => props.reader,
  () => {
    bindReader()
  },
)

watch(open, (value) => {
  if (value) {
    void nextTick().then(positionPanel)
  }
})
</script>

<template>
  <div
    ref="triggerRef"
    class="relative"
  >
    <button
      v-if="isCompact"
      class="inline-flex min-h-11 items-center gap-1 px-2 text-sm tabular-nums text-muted-foreground"
      :class="open ? 'text-foreground' : ''"
      type="button"
      :title="t('reader.pdfPageInfo', 'Current page / total pages')"
      :aria-label="t('reader.pdfPageInfo', 'Current page / total pages')"
      :aria-expanded="open"
      @click="toggleOpen"
    >
      {{ currentPage }} / {{ numberOfPages }}
      <ChevronsUpDown class="size-3.5 shrink-0 opacity-70" />
    </button>
    <Button
      v-else
      size="sm"
      :variant="open ? 'secondary' : 'ghost'"
      type="button"
      class="min-w-14 px-2 text-xs tabular-nums font-normal"
      :title="t('reader.pdfPageInfo', 'Current page / total pages')"
      :aria-label="t('reader.pdfPageInfo', 'Current page / total pages')"
      :aria-expanded="open"
      @click="toggleOpen"
    >
      {{ currentPage }} / {{ numberOfPages }}
    </Button>
    <Teleport
      v-if="rootEl"
      :to="rootEl"
    >
      <Transition name="pop-scale">
      <div
        v-if="open"
        ref="panelRef"
        :class="popFromTriggerClass(panelAbove, 'center')"
        class="flex min-h-0 flex-col overflow-hidden rounded-md border bg-popover p-2 shadow-md"
        data-reader-overlay
        :dir="triggerDir"
        :style="panelStyle"
        @pointerdown.stop
      >
        <div class="thin-scrollbar grid min-h-0 flex-1 grid-cols-7 gap-1 overflow-auto">
          <button
            v-for="page in pageNumbers"
            :key="page"
            type="button"
            class="flex items-center justify-center rounded-sm border border-border/50 px-2 py-2 text-xs leading-none tabular-nums hover:bg-accent"
            :class="page === currentPage ? 'border-border bg-primary/80 text-primary-foreground hover:bg-primary' : ''"
            :data-current-page="page === currentPage ? '' : undefined"
            @click="gotoPage(page)"
          >
            {{ page }}
          </button>
        </div>
      </div>
      </Transition>
    </Teleport>
  </div>
</template>
