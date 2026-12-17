<script setup lang="ts">
import { EventNames, type Reader } from '@foxycape/core/kernal'
import {
  calcToolbarPosition,
  DEFAULT_TOOLBAR_CONTAINER_INSET,
  type ToolbarPreferPosition,
} from '@foxycape/core/kernal/html/geometry'
import type { FlipMode } from '@foxycape/core/kernal/types'
import {
  rendererHasVerticalLayout,
  resolveRendererFlipMode,
} from '@foxycape/core/mediaTypes/html/renderer/layout/applyLayoutClasses'
import { ArrowRight } from '@lucide/vue'
import { computed, inject, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { BOOK_LAYOUT_DIR_KEY } from '@/components/reader-chrome/textDirection'
import { Button } from '@/components/ui/button'
import { useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { closeHtmlFootnote, htmlFootnoteState } from './htmlFootnoteState'

const props = defineProps<{
  reader: Reader
  hostEl: HTMLElement
}>()

const { t } = useLocale()
const bookTextDir = inject(BOOK_LAYOUT_DIR_KEY, computed(() => 'ltr' as const))
const footnote = computed(() => htmlFootnoteState(props.reader).value)

const REPOSITION_EVENTS = [
  EventNames.LayoutChange,
  EventNames.DocumentSizeChange,
  EventNames.RendererContainerSizeChange,
  EventNames.PageChange,
] as const

const popoverEl = ref<HTMLElement | null>(null)
const isVisible = ref(false)
const isPositioned = ref(false)
const originClass = ref('pop-origin-center')
const isLeaving = ref(false)
const left = ref(0)
const top = ref(0)
let showToken = 0

const mountEl = computed(
  () => props.reader.getRootContainer() ?? props.hostEl,
)

const popoverClass = computed(() => [
  'pointer-events-auto absolute z-50 max-h-48 w-[min(20rem,calc(100%-2rem))] max-w-[28rem] overflow-auto rounded-md border bg-popover px-3 pt-2 pb-3 text-sm text-popover-foreground shadow-lg thin-scrollbar',
  isPositioned.value ? 'pop-scale' : 'invisible pointer-events-none',
  isPositioned.value ? originClass.value : '',
  isLeaving.value ? 'pop-scale-leave-active' : '',
])

const getPositionContainer = (): HTMLElement | null =>
  props.reader.getRenderer()?.getRendererContainer() ?? props.hostEl

const getPreferPosition = (): ToolbarPreferPosition => {
  const container = getPositionContainer()
  if (rendererHasVerticalLayout(container)) {
    return 'right'
  }
  return 'bottom'
}

const getFlipMode = (): FlipMode | undefined => {
  const container = getPositionContainer()
  if (!container) {
    return undefined
  }
  return resolveRendererFlipMode(container)
}

const toMountPoint = (clientLeft: number, clientTop: number) => {
  const mount = mountEl.value
  if (!mount) {
    return { left: clientLeft, top: clientTop }
  }
  const rect = mount.getBoundingClientRect()
  return {
    left: clientLeft - rect.left + mount.scrollLeft,
    top: clientTop - rect.top + mount.scrollTop,
  }
}

const applyPosition = () => {
  const container = getPositionContainer()
  const popover = popoverEl.value
  const anchor = footnote.value?.element
  if (!container || !popover || !anchor) {
    return false
  }
  void popover.offsetWidth
  const pos = calcToolbarPosition(
    container,
    anchor,
    popover,
    getPreferPosition(),
    getFlipMode(),
    DEFAULT_TOOLBAR_CONTAINER_INSET,
  )
  if (!pos.visible) {
    return false
  }
  const local = toMountPoint(pos.left, pos.top)
  left.value = local.left
  top.value = local.top
  const anchorRect = anchor.getBoundingClientRect()
  const anchorLocal = toMountPoint(anchorRect.left, anchorRect.top)
  originClass.value = local.top >= anchorLocal.top ? 'pop-origin-top' : 'pop-origin-bottom'
  return true
}

const resetEnter = () => {
  isPositioned.value = false
  isLeaving.value = false
}

const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

const finishHide = () => {
  isVisible.value = false
  resetEnter()
}

const hide = () => {
  showToken += 1
  if (!isVisible.value || isLeaving.value) {
    return
  }
  if (!isPositioned.value || prefersReducedMotion()) {
    finishHide()
    return
  }
  isLeaving.value = true
}

const close = () => {
  hide()
  closeHtmlFootnote(props.reader)
}

const show = async () => {
  const token = ++showToken
  resetEnter()
  isVisible.value = true
  await nextTick()
  if (token !== showToken) {
    return
  }
  if (!applyPosition()) {
    close()
    return
  }
  await nextTick()
  if (token !== showToken) {
    return
  }
  isPositioned.value = true
}

const isFootnoteOpen = () =>
  Boolean(footnote.value?.isFootnote && footnote.value.footnote && footnote.value.element)

const canGotoFootnote = computed(() =>
  Boolean(footnote.value?.footnoteIsVisible && footnote.value.targetHref),
)

const gotoFootnote = async () => {
  const href = footnote.value?.targetHref
  if (!href) {
    return
  }
  const location = await props.reader.getFileParser()?.buildLocation(href)
  if (!location) {
    return
  }
  location.storeCurrent = true
  location.from = 'internal-link'
  close()
  await props.reader.goto(location)
}

const repositionIfVisible = () => {
  if (!isVisible.value || !popoverEl.value) {
    return
  }
  if (!applyPosition()) {
    close()
  }
}

const onEnterAnimationEnd = (event: AnimationEvent) => {
  if (event.target !== event.currentTarget) {
    return
  }
  if (!isLeaving.value || event.animationName !== 'pop-scale-out') {
    return
  }
  finishHide()
}

const bindReaderEvents = (reader: Reader | null) => {
  if (!reader?.events) {
    return
  }
  for (const name of REPOSITION_EVENTS) {
    reader.events.on(name, repositionIfVisible)
  }
}

const unbindReaderEvents = (reader: Reader | null) => {
  if (!reader?.events) {
    return
  }
  for (const name of REPOSITION_EVENTS) {
    reader.events.off(name, repositionIfVisible)
  }
}

useHistoryLayer(
  () => Boolean(footnote.value?.isFootnote && footnote.value.footnote),
  () => {
    closeHtmlFootnote(props.reader)
  },
)

watch(
  footnote,
  () => {
    if (!isFootnoteOpen()) {
      hide()
      return
    }
    void show()
  },
  { immediate: true },
)

watch(
  () => props.reader,
  (reader, prev) => {
    unbindReaderEvents(prev ?? null)
    bindReaderEvents(reader)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  unbindReaderEvents(props.reader)
})
</script>

<template>
  <Teleport :to="mountEl">
    <div
      v-show="isVisible"
      ref="popoverEl"
      :class="popoverClass"
      :dir="bookTextDir"
      :style="{ left: `${left}px`, top: `${top}px` }"
      data-id="footnote-popover"
      @pointerdown.stop
      @click.stop
      @animationend="onEnterAnimationEnd"
    >
      <div class="mb-2 flex items-center justify-between gap-2">
        <span class="text-xs text-muted-foreground">{{ t('reader.footnote', 'Footnote') }}</span>
        <Button
          v-if="canGotoFootnote"
          size="icon-sm"
          variant="ghost"
          type="button"
          class="group/hit -m-1 size-8 bg-transparent p-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
          :title="t('reader.gotoFootnote', 'Go to footnote')"
          :aria-label="t('reader.gotoFootnote', 'Go to footnote')"
          @click="gotoFootnote"
        >
          <span class="inline-flex size-6 items-center justify-center rounded-md group-hover/hit:bg-accent">
            <ArrowRight class="rtl:-scale-x-100" />
          </span>
        </Button>
      </div>
      <p class="whitespace-pre-wrap">{{ footnote?.footnote?.trim() }}</p>
    </div>
  </Teleport>
</template>
