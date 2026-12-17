<script lang="ts">
const expandedTextIds = new Set<string>()
</script>

<script setup lang="ts">
import { ChevronDown, ChevronUp } from '@lucide/vue'
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useLocale } from '@/i18n'

const props = withDefaults(
  defineProps<{
    text: string
    persistId?: string
    class?: string
    style?: Record<string, string>
    clampLines?: 2 | 5
  }>(),
  {
    clampLines: 5,
  },
)

const emit = defineEmits<{
  click: [event: MouseEvent]
  expandedChange: [expanded: boolean]
}>()

const { t } = useLocale()
const isExpanded = ref(Boolean(props.persistId && expandedTextIds.has(props.persistId)))
const canExpand = ref(isExpanded.value)
const isHovering = ref(false)
const textEl = ref<HTMLElement | null>(null)
let observer: ResizeObserver | null = null
let leaveTimer = 0

const keepExpandButtonVisible = () => {
  window.clearTimeout(leaveTimer)
  isHovering.value = true
}

const scheduleHideExpandButton = () => {
  window.clearTimeout(leaveTimer)
  leaveTimer = window.setTimeout(() => {
    isHovering.value = Boolean(textEl.value?.matches(':hover'))
  }, 80)
}

const OVERFLOW_TOLERANCE_PX = 4

const persistExpanded = (expanded: boolean) => {
  if (!props.persistId) {
    return
  }
  if (expanded) {
    expandedTextIds.add(props.persistId)
    return
  }
  expandedTextIds.delete(props.persistId)
}

const restoreExpanded = () => {
  isExpanded.value = Boolean(props.persistId && expandedTextIds.has(props.persistId))
  canExpand.value = isExpanded.value
}

const resolveLineHeight = (styles: CSSStyleDeclaration) => {
  const parsed = Number.parseFloat(styles.lineHeight)
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed
  }
  const fontSize = Number.parseFloat(styles.fontSize)
  return Number.isFinite(fontSize) && fontSize > 0 ? fontSize * 1.55 : 22
}

const measureOverflow = () => {
  const el = textEl.value
  if (!el) {
    return
  }
  if (isExpanded.value) {
    canExpand.value = true
    return
  }
  if (el.clientWidth <= 1) {
    canExpand.value = false
    return
  }
  const styles = getComputedStyle(el)
  const lineHeight = resolveLineHeight(styles)
  const paddingY =
    (Number.parseFloat(styles.paddingTop) || 0) +
    (Number.parseFloat(styles.paddingBottom) || 0)
  const contentHeight = el.scrollHeight - paddingY
  const maxContentHeight = lineHeight * props.clampLines
  canExpand.value = contentHeight > maxContentHeight + OVERFLOW_TOLERANCE_PX
}

const toggleExpand = (event: MouseEvent) => {
  event.preventDefault()
  event.stopPropagation()
  keepExpandButtonVisible()
  isExpanded.value = !isExpanded.value
  persistExpanded(isExpanded.value)
  if (isExpanded.value) {
    canExpand.value = true
  }
  emit('expandedChange', isExpanded.value)
  if (!isExpanded.value) {
    void nextTick(measureOverflow)
  }
}

onMounted(() => {
  restoreExpanded()
  void nextTick(measureOverflow)
  observer = new ResizeObserver(() => {
    measureOverflow()
  })
  if (textEl.value) {
    observer.observe(textEl.value)
  }
})

watch(
  () => [props.persistId, props.text, props.clampLines] as const,
  async ([persistId], [previousPersistId]) => {
    if (persistId !== previousPersistId) {
      restoreExpanded()
      await nextTick()
      measureOverflow()
      return
    }
    isExpanded.value = false
    persistExpanded(false)
    canExpand.value = false
    await nextTick()
    measureOverflow()
  },
)

onBeforeUnmount(() => {
  window.clearTimeout(leaveTimer)
  observer?.disconnect()
})
</script>

<template>
  <div
    ref="textEl"
    :class="cn(
      'relative whitespace-pre-wrap break-words [overflow-wrap:anywhere]',
      isExpanded ? '' : props.clampLines === 2 ? 'line-clamp-2 overflow-hidden' : 'line-clamp-5 overflow-hidden',
      props.class,
    )"
    :style="style"
    @pointerenter="keepExpandButtonVisible"
    @pointerleave="scheduleHideExpandButton"
    @click="emit('click', $event)"
  >
    <slot>{{ text }}</slot>
    <Button
      v-if="canExpand"
      type="button"
      size="icon-xs"
      variant="secondary"
      :class="cn(
        'group/hit absolute -end-0.5 -bottom-0.5 z-10 size-8 cursor-pointer bg-transparent p-0 shadow-none hover:bg-transparent hover:opacity-100 focus-visible:opacity-100',
        isHovering ? 'opacity-100' : 'opacity-0',
      )"
      :title="isExpanded
        ? t('reader.collapseText', 'Collapse')
        : t('reader.expandText', 'Expand')"
      :aria-label="isExpanded
        ? t('reader.collapseText', 'Collapse')
        : t('reader.expandText', 'Expand')"
      :aria-expanded="isExpanded"
      @click="toggleExpand"
    >
      <span class="inline-flex size-6 items-center justify-center rounded-md bg-secondary shadow-sm">
        <ChevronUp v-if="isExpanded" class="size-3" />
        <ChevronDown v-else class="size-3" />
      </span>
    </Button>
  </div>
</template>
