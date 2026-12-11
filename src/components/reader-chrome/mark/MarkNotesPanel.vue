<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import {
  NOTE_MAX_LENGTH,
  getNotes,
  removeNote,
  upsertNote,
  type Mark,
} from '@/services/mark/Mark'
import type { IMarker } from '@/services/mark/IMarker'
import { useLocale } from '@/i18n'
import { getCurrentNotifier } from '@/notifier/notifierActivator'
import { Button } from '@/components/ui/button'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'

export type NotesStartMode = 'add' | 'list' | 'edit'

const props = defineProps<{
  markId: string
  getMarker: () => IMarker | undefined
  startMode?: NotesStartMode
  expanded?: boolean
}>()

const emit = defineEmits<{
  changed: []
  layout: []
  saved: []
  toggleExpanded: []
}>()

const { t } = useLocale()

const isReady = ref(false)
const currentMark = shallowRef<Mark | null>(null)
const activeNoteId = ref('')
const draft = ref('')
const textareaEl = shallowRef<HTMLTextAreaElement | null>(null)
const isFlushing = ref(false)
const SCROLLBAR_FALLBACK_PX = 9

let pointerShieldEl: HTMLDivElement | null = null

const removePointerShield = () => {
  const el = pointerShieldEl
  pointerShieldEl = null
  if (!el) {
    return
  }
  window.setTimeout(() => {
    el.remove()
  }, 0)
}

const isScrollbarPointer = (textarea: HTMLTextAreaElement, event: PointerEvent) => {
  const rect = textarea.getBoundingClientRect()
  const x = event.clientX - rect.left
  const y = event.clientY - rect.top
  const verticalGutter = textarea.offsetWidth - textarea.clientWidth
  const horizontalGutter = textarea.offsetHeight - textarea.clientHeight
  const verticalSize = verticalGutter > 0 ? verticalGutter : SCROLLBAR_FALLBACK_PX
  const horizontalSize = horizontalGutter > 0 ? horizontalGutter : SCROLLBAR_FALLBACK_PX
  if (textarea.scrollHeight > textarea.clientHeight) {
    const rtl = getComputedStyle(textarea).direction === 'rtl'
    const onVertical = rtl ? x <= verticalSize : x >= rect.width - verticalSize
    if (onVertical) {
      return true
    }
  }
  return textarea.scrollWidth > textarea.clientWidth && y >= rect.height - horizontalSize
}

const captureTextareaPointer = (event: PointerEvent) => {
  if (event.button !== 0 || event.pointerType === 'touch') {
    return
  }
  const textarea = event.currentTarget
  if (!(textarea instanceof HTMLTextAreaElement) || isScrollbarPointer(textarea, event)) {
    return
  }
  try {
    textarea.setPointerCapture(event.pointerId)
  } catch {
    return
  }
  const doc = textarea.ownerDocument
  if (!pointerShieldEl) {
    pointerShieldEl = doc.createElement('div')
    pointerShieldEl.setAttribute('aria-hidden', 'true')
    pointerShieldEl.style.cssText = 'position:fixed;inset:0;z-index:2147483646;cursor:text;'
  }
  if (!pointerShieldEl.isConnected) {
    doc.body.appendChild(pointerShieldEl)
  }
}

const releaseTextareaPointer = (event: PointerEvent) => {
  const textarea = event.currentTarget
  if (textarea instanceof HTMLTextAreaElement && textarea.hasPointerCapture(event.pointerId)) {
    try {
      textarea.releasePointerCapture(event.pointerId)
    } catch {
      // Capture was already released.
    }
  }
  removePointerShield()
}

const draftLength = computed(() => draft.value.trim().length)

const isDraftTooLong = computed(() => draftLength.value > NOTE_MAX_LENGTH)

type PersistStatus = 'saved' | 'unchanged' | 'empty' | 'tooLong' | 'failed' | 'busy'

const resetDraft = () => {
  activeNoteId.value = ''
  draft.value = ''
}

const fillFirstNote = (mark: Mark | null) => {
  const note = mark ? getNotes(mark)[0] : undefined
  if (!note) {
    resetDraft()
    return
  }
  activeNoteId.value = note.id
  draft.value = note.content
}

const loadMark = async (markId: string) => {
  isReady.value = false
  if (!markId) {
    currentMark.value = null
    resetDraft()
    isReady.value = true
    await requestLayout()
    return
  }
  const mark = await props.getMarker()?.getMark(markId)
  currentMark.value = mark ?? null
  fillFirstNote(currentMark.value)
  isReady.value = true
  await requestLayout()
  await nextTick()
  textareaEl.value?.focus()
}

const requestLayout = async () => {
  await nextTick()
  emit('layout')
}

const persistDraft = async (): Promise<PersistStatus> => {
  if (!isReady.value) {
    return 'failed'
  }
  if (isFlushing.value) {
    return 'busy'
  }
  const marker = props.getMarker()
  const markId = currentMark.value?.markId || props.markId
  if (!marker || !markId) {
    return 'failed'
  }
  const mark = await marker.getMark(markId)
  if (!mark) {
    return 'failed'
  }
  isFlushing.value = true
  try {
    const next = draft.value.trim()
    const noteId = activeNoteId.value || undefined
    if (!next) {
      if (!noteId) {
        return 'empty'
      }
      removeNote(mark, noteId)
      await marker.updateMark(markId, mark)
      currentMark.value = (await marker.getMark(markId)) ?? mark
      fillFirstNote(currentMark.value)
      emit('changed')
      return 'saved'
    }
    if (next.length > NOTE_MAX_LENGTH) {
      return 'tooLong'
    }
    const first = getNotes(mark)[0]
    const boundId = noteId || first?.id
    const prev = boundId
      ? getNotes(mark).find((note) => note.id === boundId)?.content.trim()
      : undefined
    if (next === prev) {
      activeNoteId.value = boundId || ''
      return 'unchanged'
    }
    const note = upsertNote(mark, { id: boundId, content: next })
    await marker.updateMark(markId, mark)
    currentMark.value = (await marker.getMark(markId)) ?? mark
    activeNoteId.value = note.id
    emit('changed')
    return 'saved'
  } catch {
    return 'failed'
  } finally {
    isFlushing.value = false
  }
}

const saveEdit = async () => {
  const status = await persistDraft()
  if (status === 'busy' || status === 'tooLong') {
    return
  }
  const notifier = getCurrentNotifier()
  if (status === 'failed') {
    notifier.error(t('reader.noteSaveFailed', 'Couldn’t save the note'))
    return
  }
  if (status === 'empty') {
    notifier.info(t('reader.noteSaveEmpty', 'Write a note before saving'))
    return
  }
  notifier.success(t('reader.noteSaved', 'Note saved'))
  emit('saved')
}

watch(
  () => [props.markId, props.startMode] as const,
  ([markId]) => {
    void loadMark(markId)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  removePointerShield()
  void persistDraft()
})
</script>

<template>
  <div
    data-mark-notes-panel
    class="flex w-full flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-md"
    :class="expanded ? 'h-full min-h-0 max-h-none' : 'max-h-[min(70vh,480px)]'"
    @pointerdown.stop
  >
    <div v-if="isReady" class="grid min-h-10 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-1 px-3 py-1">
      <div />
      <span class="text-center text-[13px] font-normal leading-[1.4]">{{ t('reader.markNote', 'Note') }}</span>
      <div class="flex items-center justify-end gap-1.5">
        <span
          v-if="isDraftTooLong"
          class="text-xs tabular-nums leading-none"
        >
          <span class="text-destructive">{{ draftLength }}</span><span class="text-muted-foreground">/{{ NOTE_MAX_LENGTH }}</span>
        </span>
        <!--
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          class="size-7"
          :aria-label="expanded ? t('reader.collapseNotes', 'Restore note size') : t('reader.expandNotes', 'Enlarge note')"
          :title="expanded ? t('reader.collapseNotes', 'Restore note size') : t('reader.expandNotes', 'Enlarge note')"
          :aria-pressed="expanded"
          @click.stop="emit('toggleExpanded')"
        >
          <Minimize2 v-if="expanded" class="size-3.5" />
          <Maximize2 v-else class="size-3.5" />
        </Button>
        -->
        <Button
          type="button"
          variant="ghost"
          class="h-7 px-2.5 text-[13px] font-normal"
          @click.stop="saveEdit"
        >
          {{ t('reader.saveNote', 'Save') }}
        </Button>
      </div>
    </div>

    <textarea
      v-if="isReady"
      ref="textareaEl"
      v-model="draft"
      class="mx-2.5 box-border min-h-[88px] w-[calc(100%-20px)] resize-none touch-pan-y overflow-auto overscroll-contain rounded-lg border border-border bg-transparent p-2 font-[inherit] text-sm font-normal leading-normal text-inherit outline-none placeholder:text-muted-foreground"
      :class="[
        THIN_SCROLLBAR_CLASS,
        'mb-2.5',
        expanded ? 'min-h-0 max-h-none flex-1' : 'max-h-[180px] shrink-0',
      ]"
      rows="10"
      :placeholder="t('reader.notePlaceholder', 'Write a note…')"
      spellcheck="true"
      @pointerdown="captureTextareaPointer"
      @pointerup="releaseTextareaPointer"
      @pointercancel="releaseTextareaPointer"
      @lostpointercapture="removePointerShield"
    />
  </div>
</template>
