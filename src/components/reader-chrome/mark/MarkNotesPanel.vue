<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { ChevronDown, Maximize2, Minimize2, Pencil, Plus, Trash2 } from '@lucide/vue'
import {
  NOTE_MAX_LENGTH,
  getLatestNote,
  getNotes,
  removeNote,
  upsertNote,
  type Mark,
  type Note,
} from '@/mark/Mark'
import type { IMarker } from '@/mark/IMarker'
import { useLocale } from '@/i18n'
import { formatDisplayDate } from '@/lib/formatDisplayDate'
import { getAppNotifier } from '@/notifier/getAppNotifier'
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
  toggleExpanded: []
}>()

const { t, language } = useLocale()

const isReady = ref(false)
const currentMark = shallowRef<Mark | null>(null)
const notes = ref<Note[]>([])
const activeNoteId = ref('')
const draft = ref('')
const listExpanded = ref(false)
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
  if (event.button !== 0) {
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

const syncNotes = (mark: Mark | null) => {
  notes.value = mark ? getNotes(mark).map((note) => ({ ...note })) : []
}

const formatNoteDate = (note: Note) => {
  const stamp = note.updatedAt || note.createdAt
  if (!stamp) {
    return { label: '', title: '' }
  }
  return formatDisplayDate(stamp, {
    locale: language.value,
    todayLabel: t('reader.dateToday', 'Today'),
    yesterdayLabel: t('reader.dateYesterday', 'Yesterday'),
  })
}

const notesLabel = computed(() =>
  t('reader.otherNotes', 'Notes ({count})', { count: notes.value.length }),
)

const showAddNote = computed(() => notes.value.length > 0)

const draftLength = computed(() => draft.value.trim().length)

const isDraftTooLong = computed(() => draftLength.value > NOTE_MAX_LENGTH)

type PersistStatus = 'saved' | 'unchanged' | 'empty' | 'tooLong' | 'failed' | 'busy'

const resetDraft = () => {
  activeNoteId.value = ''
  draft.value = ''
}

const fillLatestNote = () => {
  const latest = getLatestNote({ notes: notes.value })
  if (!latest) {
    resetDraft()
    return
  }
  activeNoteId.value = latest.id
  draft.value = latest.content
}

const loadMark = async (markId: string) => {
  isReady.value = false
  listExpanded.value = false
  if (!markId) {
    currentMark.value = null
    syncNotes(null)
    resetDraft()
    isReady.value = true
    await requestLayout()
    return
  }
  const mark = await props.getMarker()?.getMark(markId)
  currentMark.value = mark ?? null
  syncNotes(mark ?? null)
  if (props.startMode === 'add' || notes.value.length === 0) {
    resetDraft()
  } else {
    fillLatestNote()
  }
  isReady.value = true
  await requestLayout()
  await nextTick()
  textareaEl.value?.focus()
}

const requestLayout = async () => {
  await nextTick()
  emit('layout')
}

const focusDraft = async () => {
  await nextTick()
  textareaEl.value?.focus()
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
      syncNotes(currentMark.value)
      emit('changed')
      return 'saved'
    }
    if (next.length > NOTE_MAX_LENGTH) {
      return 'tooLong'
    }
    const prev = noteId
      ? getNotes(mark).find((note) => note.id === noteId)?.content.trim()
      : undefined
    if (next === prev) {
      return 'unchanged'
    }
    const note = upsertNote(mark, { id: noteId, content: next })
    await marker.updateMark(markId, mark)
    currentMark.value = (await marker.getMark(markId)) ?? mark
    syncNotes(currentMark.value)
    activeNoteId.value = note.id
    emit('changed')
    return 'saved'
  } catch {
    return 'failed'
  } finally {
    isFlushing.value = false
  }
}

const addNote = async () => {
  const status = await persistDraft()
  if (status === 'tooLong') {
    return
  }
  resetDraft()
  await focusDraft()
}

const selectNote = async (noteId: string, content: string) => {
  if (noteId === activeNoteId.value) {
    return
  }
  const status = await persistDraft()
  if (status === 'tooLong') {
    return
  }
  activeNoteId.value = noteId
  draft.value = content
  await focusDraft()
}

const saveEdit = async () => {
  const status = await persistDraft()
  if (status === 'busy' || status === 'tooLong') {
    return
  }
  const notifier = getAppNotifier()
  if (status === 'failed') {
    notifier.error(t('reader.noteSaveFailed', 'Couldn’t save the note'))
    return
  }
  if (status === 'empty') {
    notifier.info(t('reader.noteSaveEmpty', 'Write a note before saving'))
    return
  }
  notifier.success(t('reader.noteSaved', 'Note saved'))
}

const deleteNote = async (noteId: string) => {
  const marker = props.getMarker()
  const markId = currentMark.value?.markId || props.markId
  if (!marker || !markId) {
    return
  }
  const mark = await marker.getMark(markId)
  if (!mark) {
    return
  }
  const deletedActive = noteId === activeNoteId.value
  if (deletedActive) {
    resetDraft()
  }
  removeNote(mark, noteId)
  await marker.updateMark(markId, mark)
  currentMark.value = (await marker.getMark(markId)) ?? mark
  syncNotes(currentMark.value)
  if (deletedActive) {
    fillLatestNote()
  }
  emit('changed')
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
      <div class="flex items-center">
        <Button
          v-if="showAddNote"
          type="button"
          size="icon-sm"
          variant="ghost"
          class="size-7"
          :aria-label="t('reader.addNote', 'Add note')"
          :title="t('reader.addNote', 'Add note')"
          @click.stop="addNote"
        >
          <Plus class="size-4" />
        </Button>
      </div>
      <span class="text-center text-[13px] font-normal leading-[1.4]">{{ t('reader.markNote', 'Note') }}</span>
      <div class="flex items-center justify-end gap-1.5">
        <span
          v-if="isDraftTooLong"
          class="text-xs tabular-nums leading-none"
        >
          <span class="text-destructive">{{ draftLength }}</span><span class="text-muted-foreground">/{{ NOTE_MAX_LENGTH }}</span>
        </span>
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
      class="mx-2.5 box-border min-h-[88px] w-[calc(100%-20px)] resize-none overflow-auto rounded-lg border border-border bg-transparent p-2 font-[inherit] text-sm font-normal leading-normal text-inherit outline-none placeholder:text-muted-foreground"
      :class="[
        THIN_SCROLLBAR_CLASS,
        expanded ? 'min-h-0 max-h-none flex-1' : 'max-h-[180px] shrink-0',
        notes.length > 1 ? 'mb-1' : 'mb-2.5',
      ]"
      rows="10"
      :placeholder="t('reader.notePlaceholder', 'Write a note…')"
      spellcheck="true"
      @pointerdown="captureTextareaPointer"
      @pointerup="releaseTextareaPointer"
      @pointercancel="releaseTextareaPointer"
      @lostpointercapture="removePointerShield"
    />

    <div
      v-if="isReady && notes.length > 1"
      class="flex min-h-0 flex-col overflow-hidden px-2.5 pb-2.5"
    >
      <button
        type="button"
        class="flex shrink-0 items-center gap-1 rounded-md px-1 py-1.5 text-start text-xs text-muted-foreground hover:text-foreground"
        :aria-expanded="listExpanded"
        @click.stop="listExpanded = !listExpanded"
      >
        <ChevronDown
          class="size-3.5 shrink-0 transition-transform"
          :class="listExpanded ? '' : '-rotate-90 rtl:rotate-90'"
        />
        <span>{{ notesLabel }}</span>
      </button>
      <div
        v-if="listExpanded"
        class="flex max-h-48 min-h-0 flex-col gap-2 overflow-auto"
        :class="THIN_SCROLLBAR_CLASS"
      >
        <div
          v-for="note in notes"
          :key="note.id"
          class="group flex flex-col gap-1 rounded-lg bg-foreground/[0.025] ps-3 pe-1.5 pt-2.5 pb-1.5"
        >
          <p class="m-0 text-sm font-normal leading-normal whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
            {{ note.content }}
          </p>
          <div class="flex flex-nowrap items-center justify-between gap-2">
            <span
              class="min-w-0 truncate text-xs leading-8 text-muted-foreground"
              :title="formatNoteDate(note).title"
            >
              {{ formatNoteDate(note).label }}
            </span>
            <div class="flex shrink-0 justify-end">
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                class="size-8"
                :class="note.id === activeNoteId
                  ? 'text-brand-primary hover:text-brand-primary'
                  : 'opacity-50 hover:text-foreground hover:opacity-85'"
                :aria-label="t('reader.editNote', 'Edit')"
                :title="t('reader.editNote', 'Edit')"
                :aria-pressed="note.id === activeNoteId"
                @click.stop="selectNote(note.id, note.content)"
              >
                <Pencil class="size-3.5" />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                class="size-8 opacity-50 hover:text-foreground hover:opacity-85"
                :aria-label="t('reader.deleteNote', 'Delete note')"
                :title="t('reader.deleteNote', 'Delete note')"
                @click.stop="deleteNote(note.id)"
              >
                <Trash2 class="size-3.5" />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
