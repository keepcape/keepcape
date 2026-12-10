<script setup lang="ts">
import { computed, watch } from 'vue'
import type { MarkStyleName } from '@/services/mark/types'
import {
  Baseline,
  EllipsisVertical,
  Highlighter,
  Languages,
  BookA,
  MessageCircleQuestionMark,
  Settings,
  Share2,
  Sparkles,
  SpellCheck2,
  SquarePen,
  Volume2,
} from '@lucide/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { isReaderDismissMaskEvent, useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { useSettingsStore } from '@/stores'
import type { MarkToolbarActionLabels } from './types'

type OverflowActionId =
  | 'markPen'
  | 'wavy'
  | 'underline'
  | 'note'
  | 'tts'
  | 'translate'
  | 'explain'
  | 'lookup'
  | 'ai'

const props = defineProps<{
  labels: MarkToolbarActionLabels
  showNoteButton?: boolean
  mountEl: HTMLElement
  actionBtnClass: string
  active?: boolean
  open?: boolean
  captureHistory?: boolean
}>()

const emit = defineEmits<{
  styleClick: [styleName: MarkStyleName]
  openNotes: []
  openTranslate: []
  openAi: []
  explainPassage: []
  lookupWord: []
  speakFromHere: []
  openSettings: []
  share: []
  requestHide: []
  'update:open': [value: boolean]
}>()

const { t } = useLocale()
const settings = useSettingsStore()
const isMoreOpen = computed({
  get: () => props.open === true,
  set: (open) => {
    emit('update:open', open)
  },
})
const isMenuOpen = computed({
  get: () => props.active !== false && isMoreOpen.value,
  set: (open) => {
    isMoreOpen.value = open
  },
})

watch(
  () => props.active,
  (active) => {
    if (active === false && props.open) {
      isMoreOpen.value = false
    }
  },
)

useHistoryLayer(
  () => props.captureHistory !== false && isMenuOpen.value,
  () => {
    isMoreOpen.value = false
  },
)
const moreItemClass =
  'flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-sm outline-none hover:bg-accent focus:outline-none focus-visible:outline-none focus-visible:ring-0'

const visibility = computed(() => settings.reader)
const showNoteInOverflow = computed(
  () => props.showNoteButton !== false && !visibility.value.displayNoteInToolbar,
)

const overflowItems = computed(() => {
  const items: { id: OverflowActionId; label: string; onClick: () => void }[] = []
  if (!visibility.value.displayMarkPenInToolbar) {
    items.push({
      id: 'markPen',
      label: props.labels.markPen(),
      onClick: () => emit('styleClick', 'mark_pen'),
    })
  }
  if (!visibility.value.displayWavyInToolbar) {
    items.push({
      id: 'wavy',
      label: props.labels.wavy(),
      onClick: () => emit('styleClick', 'wavy_line'),
    })
  }
  if (!visibility.value.displayUnderlineInToolbar) {
    items.push({
      id: 'underline',
      label: props.labels.underline(),
      onClick: () => emit('styleClick', 'underline_straight'),
    })
  }
  if (showNoteInOverflow.value) {
    items.push({
      id: 'note',
      label: props.labels.note(),
      onClick: () => emit('openNotes'),
    })
  }
  if (!visibility.value.displayTtsInToolbar) {
    items.push({
      id: 'tts',
      label: t('reader.tts', 'Read aloud'),
      onClick: () => emit('speakFromHere'),
    })
  }
  if (!visibility.value.displayTranslateInToolbar) {
    items.push({
      id: 'translate',
      label: props.labels.translate(),
      onClick: () => emit('openTranslate'),
    })
  }
  if (!visibility.value.displayExplainPassageInToolbar) {
    items.push({
      id: 'explain',
      label: props.labels.explainPassage(),
      onClick: () => emit('explainPassage'),
    })
  }
  if (!visibility.value.displayLookupWordInToolbar) {
    items.push({
      id: 'lookup',
      label: props.labels.lookupWord(),
      onClick: () => emit('lookupWord'),
    })
  }
  if (!visibility.value.displayAiInToolbar) {
    items.push({
      id: 'ai',
      label: props.labels.askAi(),
      onClick: () => emit('openAi'),
    })
  }
  return items
})

const onOverflowClick = (onClick: () => void) => {
  isMoreOpen.value = false
  onClick()
}

const onOpenSettings = () => {
  isMoreOpen.value = false
  emit('openSettings')
}

const onShare = () => {
  isMoreOpen.value = false
  emit('share')
}

const isToolbarRelatedTarget = (target: EventTarget | null | undefined) => {
  if (!(target instanceof Element)) {
    return false
  }
  return Boolean(target.closest('[data-mark-toolbar], [data-mark-toolbar-overlay]'))
}

const onInteractOutside = (event: Event) => {
  const original =
    event instanceof CustomEvent
      ? ((event.detail as { originalEvent?: Event } | undefined)?.originalEvent ?? event)
      : event
  if (isToolbarRelatedTarget(original.target) || isReaderDismissMaskEvent(original)) {
    event.preventDefault()
    return
  }
  isMoreOpen.value = false
  emit('requestHide')
}
</script>

<template>
  <PopoverRoot v-model:open="isMenuOpen">
    <PopoverTrigger as-child>
      <button
        type="button"
        :class="actionBtnClass"
        :aria-label="t('reader.more', 'More')"
        :title="t('reader.more', 'More')"
        :aria-expanded="isMoreOpen"
      >
        <EllipsisVertical class="size-4 opacity-90" />
      </button>
    </PopoverTrigger>
    <PopoverPortal :to="mountEl">
      <PopoverContent
        data-mark-toolbar-overlay
        align="end"
        hide-when-detached
        :side-offset="6"
        class="pop-scale pop-origin-trigger z-[60] min-w-32 rounded-md border bg-popover flex flex-col gap-1 px-3 py-3 text-popover-foreground shadow-md outline-none"
        @pointerdown.stop
        @open-auto-focus.prevent
        @close-auto-focus.prevent
        @interact-outside="onInteractOutside"
      >
        <button
          v-for="item in overflowItems"
          :key="item.id"
          :class="moreItemClass"
          type="button"
          @click.stop="onOverflowClick(item.onClick)"
        >
          <span class="inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground">
            <Highlighter
              v-if="item.id === 'markPen'"
              class="size-4"
            />
            <SpellCheck2
              v-else-if="item.id === 'wavy'"
              class="size-4"
            />
            <Baseline
              v-else-if="item.id === 'underline'"
              class="size-4"
            />
            <SquarePen
              v-else-if="item.id === 'note'"
              class="size-4"
            />
            <Volume2
              v-else-if="item.id === 'tts'"
              class="size-4"
            />
            <Languages
              v-else-if="item.id === 'translate'"
              class="size-4"
            />
            <MessageCircleQuestionMark
              v-else-if="item.id === 'explain'"
              class="size-4"
            />
            <BookA
              v-else-if="item.id === 'lookup'"
              class="size-4"
            />
            <Sparkles
              v-else
              class="size-4"
              :stroke-width="1.75"
            />
          </span>
          {{ item.label }}
        </button>
        <button
          :class="moreItemClass"
          type="button"
          @click.stop="onShare"
        >
          <Share2 class="size-4 shrink-0 text-muted-foreground" />
          {{ t('reader.share', 'Share') }}
        </button>
        <div
          v-if="overflowItems.length > 0"
          class="my-1 h-px bg-border"
        />
        <button
          :class="moreItemClass"
          type="button"
          @click.stop="onOpenSettings"
        >
          <Settings class="size-4 shrink-0 text-muted-foreground" />
          {{ t('reader.settings', 'Settings') }}
        </button>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
