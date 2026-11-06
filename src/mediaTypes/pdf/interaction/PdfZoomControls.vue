<script setup lang="ts">
import { EventNames, type Reader } from '@foxycape/core/kernal'
import { ChevronDown, ZoomIn, ZoomOut } from '@lucide/vue'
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
type PdfScaleOption = {
  label: string
  value: string
}

const props = withDefaults(
  defineProps<{
    reader: Reader
    variant?: 'toolbar' | 'compact'
  }>(),
  { variant: 'toolbar' },
)

const isCompact = computed(() => props.variant === 'compact')

const { t } = useLocale()
const currentScaleValue = ref('auto')
const currentScaleLabel = ref('')
const open = ref(false)
const panelRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLElement | null>(null)
const panelStyle = ref<Record<string, string>>({})
const panelAbove = ref(false)
const rootEl = computed(() => findReaderRoot(triggerRef.value))
const triggerDir = computed(() => resolveElementTextDirection(triggerRef.value))

const scaleOptions = computed<PdfScaleOption[]>(() => [
  { label: t('reader.pdfZoomAuto', 'Auto'), value: 'auto' },
  { label: t('reader.pdfZoomPageWidth', 'Page width'), value: 'page-width' },
  { label: '50%', value: '0.5' },
  { label: '75%', value: '0.75' },
  { label: '100%', value: '1' },
  { label: '150%', value: '1.5' },
  { label: '200%', value: '2' },
  { label: '300%', value: '3' },
])

const menuOptions = computed(() => {
  const options = [...scaleOptions.value]
  const matched = options.some((item) => item.value === currentScaleValue.value)
  if (!matched && currentScaleValue.value) {
    options.push({
      label: currentScaleLabel.value || currentScaleValue.value,
      value: currentScaleValue.value,
    })
  }
  return options
})

const getPdfRenderer = () => {
  const renderer = props.reader.getRenderer()
  return isPdfRenderer(renderer) ? renderer : undefined
}

const setScaleLabel = (scale: number, scaleValue: string) => {
  const values = [scaleValue]
  if (scaleValue === 'auto' || scaleValue === 'page-fit') {
    values.push('auto', 'page-fit')
  }
  const option = scaleOptions.value.find((item) => values.includes(item.value))
  currentScaleLabel.value = option ? option.label : `${Math.round(scale * 100)}%`
}

const syncFromRenderer = () => {
  const renderer = getPdfRenderer()
  if (!renderer?.scalable) {
    return
  }
  const value = renderer.scalable.currentScaleValue || 'auto'
  currentScaleValue.value = value === 'page-fit' ? 'auto' : value
  setScaleLabel(renderer.scalable.currentScale, currentScaleValue.value)
  const matched = scaleOptions.value.some((item) => item.value === currentScaleValue.value)
  if (!matched && renderer.scalable.currentScale > 0) {
    currentScaleValue.value = String(renderer.scalable.currentScale)
  }
}

const applyScale = async (value: string) => {
  const renderer = getPdfRenderer()
  if (!renderer?.scalable) {
    return
  }
  await renderer.scalable.scaleTo(value)
  syncFromRenderer()
  open.value = false
}

const zoomIn = async () => {
  const renderer = getPdfRenderer()
  await renderer?.scalable.zoomIn()
  syncFromRenderer()
}

const zoomOut = async () => {
  const renderer = getPdfRenderer()
  await renderer?.scalable.zoomOut()
  syncFromRenderer()
}

const onScaleChanging = (scale: number, scaleValue: string) => {
  currentScaleValue.value = scaleValue === 'page-fit' ? 'auto' : scaleValue
  setScaleLabel(scale, currentScaleValue.value)
}

const positionPanel = () => {
  const trigger = triggerRef.value
  const root = rootEl.value
  if (!trigger || !root) {
    return
  }
  const rect = trigger.getBoundingClientRect()
  const rootRect = root.getBoundingClientRect()
  const width = Math.min(Math.max(rect.width, 100), Math.max(root.clientWidth - 16, 0))
  let left = rect.left + rect.width / 2 - width / 2 - rootRect.left + root.scrollLeft
  left = Math.max(8, Math.min(left, root.clientWidth - width - 8))
  const placed = positionOverlayMenu({
    trigger,
    root,
    menuHeight: panelRef.value?.offsetHeight,
    gap: 6,
    maxHeight: 290,
    preferAbove: isCompact.value,
    bottomReserve: isCompact.value ? readCompactBottomReserve(root) : 0,
  })
  panelAbove.value = placed.openAbove
  panelStyle.value = {
    position: 'absolute',
    top: placed.top,
    left: `${left}px`,
    minWidth: `${width}px`,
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
  const current = panelRef.value?.querySelector('[data-current-zoom]') as HTMLElement | null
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

let unbind: (() => void) | undefined

const bindReader = () => {
  unbind?.()
  syncFromRenderer()
  const events = props.reader.events
  if (!events) {
    return
  }
  events.on(EventNames.PdfScaleChanging, onScaleChanging)
  events.on(EventNames.PdfPagesInit, syncFromRenderer)
  events.on(EventNames.LayoutChange, syncFromRenderer)
  unbind = () => {
    events.off(EventNames.PdfScaleChanging, onScaleChanging)
    events.off(EventNames.PdfPagesInit, syncFromRenderer)
    events.off(EventNames.LayoutChange, syncFromRenderer)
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
    class="flex items-center"
    :class="isCompact
      ? 'reader-pdf-zoom-compact pointer-events-auto absolute inset-x-0 z-40 justify-center gap-2 border-t bg-background px-2 py-1.5'
      : 'gap-0.5'"
    :style="isCompact ? { bottom: '0px' } : undefined"
    :data-no-sheet-drag="isCompact ? '' : undefined"
  >
    <Button
      v-if="isCompact"
      size="icon"
      variant="ghost"
      type="button"
      :title="t('reader.pdfZoomOut', 'Zoom out')"
      :aria-label="t('reader.pdfZoomOut', 'Zoom out')"
      @click="zoomOut"
    >
      <ZoomOut />
    </Button>
    <div ref="triggerRef">
      <Button
        :size="isCompact ? 'sm' : 'sm'"
        :variant="open ? 'secondary' : 'ghost'"
        type="button"
        class="max-w-28 min-w-16 gap-1 px-2 text-[13px] font-normal"
        :title="currentScaleLabel || t('reader.pdfZoom', 'Zoom')"
        :aria-label="t('reader.pdfZoom', 'Zoom')"
        :aria-expanded="open"
        aria-haspopup="listbox"
        @click="toggleOpen"
      >
        <span class="truncate text-[13px] font-normal">{{ currentScaleLabel || currentScaleValue }}</span>
        <ChevronDown class="size-3 opacity-70" />
      </Button>
    </div>
    <Teleport
      v-if="rootEl"
      :to="rootEl"
    >
      <Transition name="pop-scale">
      <div
        v-if="open"
        ref="panelRef"
        :class="popFromTriggerClass(panelAbove, 'center')"
        class="thin-scrollbar overflow-auto rounded-md border bg-popover p-2 shadow-md flex flex-col gap-0.5"
        data-reader-overlay
        :dir="triggerDir"
        role="listbox"
        :aria-label="t('reader.pdfZoom', 'Zoom')"
        :style="panelStyle"
        @pointerdown.stop
      >
        <button
          v-for="option in menuOptions"
          :key="option.value"
          type="button"
          class="flex w-full rounded-sm px-2.5 py-1.5 text-start text-[13px] font-normal hover:bg-accent"
          :class="option.value === currentScaleValue ? 'bg-primary/80 text-primary-foreground hover:bg-primary' : ''"
          role="option"
          :aria-selected="option.value === currentScaleValue"
          :data-current-zoom="option.value === currentScaleValue ? '' : undefined"
          @click="applyScale(option.value)"
        >
          {{ option.label }}
        </button>
      </div>
      </Transition>
    </Teleport>
    <Button
      v-if="!isCompact"
      size="icon-sm"
      variant="ghost"
      type="button"
      :title="t('reader.pdfZoomOut', 'Zoom out')"
      :aria-label="t('reader.pdfZoomOut', 'Zoom out')"
      @click="zoomOut"
    >
      <ZoomOut />
    </Button>
    <Button
      :size="isCompact ? 'icon' : 'icon-sm'"
      variant="ghost"
      type="button"
      :title="t('reader.pdfZoomIn', 'Zoom in')"
      :aria-label="t('reader.pdfZoomIn', 'Zoom in')"
      @click="zoomIn"
    >
      <ZoomIn />
    </Button>
  </div>
</template>
