<script setup lang="ts">
import { calcToolbarPosition } from '@foxycape/core/kernal/html/geometry'
import { ArrowRight } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { DocumentCitation } from '@/ai/chat'
import { Button } from '@/components/ui/button'
import { useDismissOnOutside, useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'

const props = defineProps<{
  open: boolean
  citation?: DocumentCitation
  anchor?: HTMLElement | null
  owner?: HTMLElement | null
}>()

const emit = defineEmits<{
  close: []
  goto: [citation: DocumentCitation]
}>()

const { t } = useLocale()
const popupEl = ref<HTMLElement | null>(null)
const left = ref(0)
const top = ref(0)
const isPositioned = ref(false)
let showToken = 0

const title = computed(
  () =>
    props.citation?.navPointTitle ||
    props.citation?.resourceTitle ||
    t('reader.inDocumentReference', 'In-document reference'),
)

const snippet = computed(() => (props.citation?.snippet ?? '').replace(/\s+/g, ' ').trim())

const close = () => {
  if (!props.open) {
    return
  }
  emit('close')
}

useHistoryLayer(
  () => props.open,
  () => close(),
)

useDismissOnOutside({
  isOpen: () => props.open,
  getRoots: () => [popupEl.value, props.anchor],
  onDismiss: close,
})

const applyPosition = () => {
  const owner = props.owner
  const popup = popupEl.value
  const anchor = props.anchor
  if (!owner || !popup || !anchor) {
    return false
  }
  void popup.offsetWidth
  const pos = calcToolbarPosition(owner, anchor, popup, 'bottom')
  if (!pos.visible) {
    return false
  }
  left.value = pos.left
  top.value = pos.top
  return true
}

const show = async () => {
  const token = ++showToken
  isPositioned.value = false
  await nextTick()
  if (token !== showToken) {
    return
  }
  if (!applyPosition()) {
    close()
    return
  }
  isPositioned.value = true
}

watch(
  () => [props.open, props.citation?.id, props.anchor] as const,
  ([open]) => {
    if (!open) {
      showToken += 1
      isPositioned.value = false
      return
    }
    void show()
  },
  { immediate: true },
)

const onDismissFromViewport = () => {
  if (props.open) {
    close()
  }
}

watch(
  () => props.owner,
  (owner, prev) => {
    prev?.removeEventListener('scroll', onDismissFromViewport, true)
    owner?.addEventListener('scroll', onDismissFromViewport, true)
  },
  { immediate: true },
)

watch(
  () => props.open,
  (open) => {
    if (open) {
      window.addEventListener('resize', onDismissFromViewport)
      return
    }
    window.removeEventListener('resize', onDismissFromViewport)
  },
)

onBeforeUnmount(() => {
  props.owner?.removeEventListener('scroll', onDismissFromViewport, true)
  window.removeEventListener('resize', onDismissFromViewport)
})

const onGoto = () => {
  const citation = props.citation
  if (!citation) {
    return
  }
  emit('goto', citation)
}
</script>

<template>
  <div
    v-show="open"
    ref="popupEl"
    class="fixed z-50 min-w-[280px] max-w-[350px] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg transition-[opacity,transform] duration-200"
    :class="isPositioned ? 'opacity-100 translate-y-0' : 'pointer-events-none invisible -translate-y-2 opacity-0'"
    :style="{ left: `${left}px`, top: `${top}px` }"
    data-reader-overlay
    @pointerdown.stop
    @click.stop
  >
    <div class="flex h-9 items-center gap-1 border-b border-border px-1.5">
      <div class="min-w-0 flex-1 truncate px-1.5 text-xs text-foreground">
        {{ title }}
      </div>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        class="size-7 shrink-0 text-muted-foreground hover:text-foreground"
        :title="t('reader.jumpToOriginal', 'Go to original')"
        :aria-label="t('reader.jumpToOriginal', 'Go to original')"
        @click="onGoto"
      >
        <ArrowRight class="size-3.5 rtl:-scale-x-100" />
      </Button>
    </div>
    <div
      :class="[THIN_SCROLLBAR_CLASS, 'max-h-[180px] min-h-8 overflow-y-auto px-3 py-2 text-sm text-muted-foreground']"
    >
      <p v-if="snippet" class="whitespace-pre-wrap">{{ snippet }}</p>
      <p v-else>{{ t('reader.citationNotFound', 'Text not found.') }}</p>
    </div>
  </div>
</template>
