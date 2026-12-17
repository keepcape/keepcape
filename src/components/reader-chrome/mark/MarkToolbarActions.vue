<script setup lang="ts">
import type { MarkStyleName } from '@/services/mark/types'
import { computed } from 'vue'
import { Sparkles, BookA, MessageCircleQuestionMark , Copy, Globe,SquarePen ,Highlighter,Eraser  , Volume2,Baseline,SpellCheck2  , ListX } from '@lucide/vue'
import { cn } from '@/lib/utils'
import { useSettingsStore } from '@/stores'
import MarkToolbarMoreMenu from './MarkToolbarMoreMenu.vue'
import type { MarkToolbarActionLabels } from './types'

const props = defineProps<{
  activeStyle: MarkStyleName | ''
  markId: string
  labels: MarkToolbarActionLabels
  showNoteButton?: boolean
  stretch?: boolean
  mountEl: HTMLElement
  active?: boolean
  moreOpen?: boolean
  captureHistory?: boolean
}>()

const emit = defineEmits<{
  copy: []
  styleClick: [styleName: MarkStyleName]
  remove: []
  openNotes: []
  openTranslate: []
  openAi: []
  explainPassage: []
  lookupWord: []
  speakFromHere: []
  openSettings: []
  share: []
  requestHide: []
  'update:moreOpen': [value: boolean]
}>()

const settings = useSettingsStore()
const visibility = computed(() => settings.reader)
const showMarkPen = computed(() => visibility.value.displayMarkPenInToolbar)
const showWavy = computed(() => visibility.value.displayWavyInToolbar)
const showUnderline = computed(() => visibility.value.displayUnderlineInToolbar)
const showNote = computed(
  () => props.showNoteButton !== false && visibility.value.displayNoteInToolbar,
)
const showTts = computed(() => visibility.value.displayTtsInToolbar)
const showTranslate = computed(() => visibility.value.displayTranslateInToolbar)
const showExplain = computed(() => visibility.value.displayExplainPassageInToolbar)
const showLookup = computed(() => visibility.value.displayLookupWordInToolbar)
const showAi = computed(() => visibility.value.displayAiInToolbar)

const actionBtnClass =
  'inline-flex min-h-8 min-w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent px-2 py-1 text-foreground/80 hover:bg-accent'
// const actionIconClass = 'block size-4 shrink-0 fill-current opacity-90'
const styleDotClass = 'absolute bottom-[-1px] size-1 rounded-full'
// const spriteViewBox = '0 0 1024 1024'
</script>

<template>
  <div
    :class="
      cn(
        'max-w-full min-w-0 items-center rounded-full border border-border bg-popover px-4 py-2 shadow-md',
        props.stretch ? 'flex w-full' : 'inline-flex',
      )
    "
  >
    <div
      data-mark-toolbar-scroll
      :class="
        cn(
          'flex min-w-0 items-center justify-safe-center gap-[7px] overflow-x-auto overscroll-x-contain touch-pan-x [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden',
          props.stretch ? 'w-full' : 'shrink',
        )
      "
    >
    <button
      type="button"
      :class="actionBtnClass"
      :aria-label="labels.copyDesc()"
      :title="labels.copyDesc()"
      @click.stop="emit('copy')"
    >
      <Copy class="size-4 opacity-90" />
    </button>

    <div
      v-if="showMarkPen"
      class="relative flex shrink-0 flex-col items-center"
    >
      <button
        type="button"
        :class="actionBtnClass"
        :aria-label="labels.markPen()"
        :title="labels.markPen()"
        @click.stop="emit('styleClick', 'mark_pen')"
      >
      <Highlighter class="size-4" />
        <!-- <span class="inline-flex size-full items-center justify-center rounded">
          <svg :class="[actionIconClass, 'bg-accent']" :viewBox="spriteViewBox" aria-hidden="true">
            <use href="#icon-font_line" />
          </svg> 
        </span>-->
      </button>
      <i :class="[styleDotClass, activeStyle === 'mark_pen' ? 'bg-[#f20c00]' : 'bg-transparent']" />
    </div>

    <div
      v-if="showWavy"
      class="relative flex shrink-0 flex-col items-center"
    >
      <button
        type="button"
        :class="actionBtnClass"
        :aria-label="labels.wavy()"
        :title="labels.wavy()"
        @click.stop="emit('styleClick', 'wavy_line')"
      >
      <SpellCheck2 class="size-4" />
        <!-- <svg :class="actionIconClass" :viewBox="spriteViewBox" aria-hidden="true">
          <use href="#icon-font-wavy" />
        </svg> -->
      </button>
      <i
        :class="[styleDotClass, activeStyle === 'wavy_line' ? 'bg-[#f20c00]' : 'bg-transparent']"
      />
    </div>

    <div
      v-if="showUnderline"
      class="relative flex shrink-0 flex-col items-center"
    >
      <button
        type="button"
        :class="actionBtnClass"
        :aria-label="labels.underline()"
        :title="labels.underline()"
        @click.stop="emit('styleClick', 'underline_straight')"
      >
      <Baseline class="size-4" />
        <!-- <svg :class="actionIconClass" :viewBox="spriteViewBox" aria-hidden="true">
          <use href="#icon-font-color" />
        </svg> -->
      </button>
      <i
        :class="[
          styleDotClass,
          activeStyle === 'underline_straight' ? 'bg-[#f20c00]' : 'bg-transparent',
        ]"
      />
    </div>

    <button
      v-if="markId"
      type="button"
      :class="actionBtnClass"
      :aria-label="labels.delete()"
      :title="labels.delete()"
      @click.stop="emit('remove')"
    > 
    <Eraser  class="size-4" />
      <!-- <svg :class="actionIconClass" :viewBox="spriteViewBox" aria-hidden="true">
        <use href="#icon-format-clear" />
      </svg> -->
    </button>

    <button
      v-if="showNote"
      type="button"
      :class="actionBtnClass"
      :aria-label="labels.note()"
      :title="labels.note()"
      @click.stop="emit('openNotes')"
    >
    <SquarePen class="size-4" />
    </button>

    <button
      v-if="showTts"
      type="button"
      :class="actionBtnClass"
      :aria-label="labels.ttsFromHere()"
      :title="labels.ttsFromHere()"
      @click.stop="emit('speakFromHere')"
    >
      <Volume2 class="size-4 opacity-90" />
    </button>

    <button
      v-if="showTranslate"
      type="button"
      :class="actionBtnClass"
      :aria-label="labels.translate()"
      :title="labels.translate()"
      @click.stop="emit('openTranslate')"
    >
      <Globe class="size-4 opacity-90" />
    </button>

    <button
      v-if="showExplain"
      type="button"
      :class="actionBtnClass"
      :aria-label="labels.explainPassage()"
      :title="labels.explainPassage()"
      @click.stop="emit('explainPassage')"
    >
      <MessageCircleQuestionMark  class="size-4 opacity-90" />
    </button>

    <button
      v-if="showLookup"
      type="button"
      :class="actionBtnClass"
      :aria-label="labels.lookupWord()"
      :title="labels.lookupWord()"
      @click.stop="emit('lookupWord')"
    >
      <BookA class="size-4 opacity-90" />
    </button>

    <button
      v-if="showAi"
      type="button"
      :class="actionBtnClass"
      :aria-label="labels.askAi()"
      :title="labels.askAi()"
      @click.stop="emit('openAi')"
    >
      <Sparkles class="size-4 opacity-90" :stroke-width="1.75" />
    </button>

    <MarkToolbarMoreMenu
      :open="moreOpen"
      :labels="labels"
      :show-note-button="showNoteButton"
      :mount-el="mountEl"
      :action-btn-class="actionBtnClass"
      :active="active"
      :capture-history="captureHistory"
      @update:open="emit('update:moreOpen', $event)"
      @style-click="emit('styleClick', $event)"
      @open-notes="emit('openNotes')"
      @open-translate="emit('openTranslate')"
      @open-ai="emit('openAi')"
      @explain-passage="emit('explainPassage')"
      @lookup-word="emit('lookupWord')"
      @speak-from-here="emit('speakFromHere')"
      @open-settings="emit('openSettings')"
      @share="emit('share')"
      @request-hide="emit('requestHide')"
    />
    </div>
  </div>
</template>
<style scoped>
.size-3\.75{
  width: calc(var(--spacing) * 3.75);
  height: calc(var(--spacing) * 3.75);
  margin-top: 0.05em;
}
</style>