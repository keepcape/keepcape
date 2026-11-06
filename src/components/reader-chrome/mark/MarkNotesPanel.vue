<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { ChevronLeft, Pencil, Plus, Trash2 } from '@lucide/vue'
import {
  getNotes,
  removeNote,
  upsertNote,
  type Mark,
  type Note,
} from '@/mark/Mark'
import type { IMarker } from '@/mark/IMarker'
import { useLocale } from '@/i18n'
import { formatDisplayDate } from '@/lib/formatDisplayDate'
import { Button } from '@/components/ui/button'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'

type PanelMode = 'list' | 'edit'

const props = defineProps<{
  markId: string
  getMarker: () => IMarker | undefined
  showListBack?: boolean
  startMode?: PanelMode
}>()

const emit = defineEmits<{
  back: []
  changed: []
  layout: []
  modeChange: [mode: PanelMode]
}>()

const { t, language } = useLocale()

const mode = ref<PanelMode>('list')
const isReady = ref(false)
const currentMark = shallowRef<Mark | null>(null)
const notes = ref<Note[]>([])
const activeNoteId = ref('')
const draft = ref('')
const textareaEl = shallowRef<HTMLTextAreaElement | null>(null)
const isFlushing = ref(false)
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

const captureTextareaPointer = (event: PointerEvent) => {
  if (event.button !== 0) {
    return
  }
  const textarea = event.currentTarget
  if (!(textarea instanceof HTMLTextAreaElement)) {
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

const title = computed(() =>
  mode.value === 'edit'
    ? t('reader.editNote', 'Edit')
    : t('reader.markNote', 'Note'),
)

const resetDraft = () => {
  activeNoteId.value = ''
  draft.value = ''
}

const loadMark = async (markId: string) => {
  isReady.value = false
  if (!markId) {
    currentMark.value = null
    syncNotes(null)
    mode.value = 'edit'
    resetDraft()
    isReady.value = true
    await requestLayout()
    return
  }
  const mark = await props.getMarker()?.getMark(markId)
  currentMark.value = mark ?? null
  syncNotes(mark ?? null)
  const startMode = props.startMode
  if (startMode === 'edit' || (startMode !== 'list' && notes.value.length === 0)) {
    mode.value = 'edit'
    resetDraft()
    isReady.value = true
    await requestLayout()
    await nextTick()
    textareaEl.value?.focus()
    return
  }
  mode.value = 'list'
  resetDraft()
  isReady.value = true
  await requestLayout()
}

const requestLayout = async () => {
  await nextTick()
  emit('layout')
}

const persistDraft = async () => {
  if (mode.value !== 'edit' || isFlushing.value) {
    return
  }
  const marker = props.getMarker()
  const markId = currentMark.value?.markId || props.markId
  if (!marker || !markId) {
    return
  }
  const mark = await marker.getMark(markId)
  if (!mark) {
    return
  }
  isFlushing.value = true
  try {
    const next = draft.value.trim()
    const noteId = activeNoteId.value || undefined
    if (!next) {
      if (!noteId) {
        return
      }
      removeNote(mark, noteId)
      await marker.updateMark(markId, mark)
      currentMark.value = (await marker.getMark(markId)) ?? mark
      syncNotes(currentMark.value)
      emit('changed')
      return
    }
    const prev = noteId
      ? getNotes(mark).find((note) => note.id === noteId)?.content.trim()
      : undefined
    if (next === prev) {
      return
    }
    const note = upsertNote(mark, { id: noteId, content: next })
    await marker.updateMark(markId, mark)
    currentMark.value = (await marker.getMark(markId)) ?? mark
    syncNotes(currentMark.value)
    activeNoteId.value = note.id
    emit('changed')
  } finally {
    isFlushing.value = false
  }
}

const enterList = async () => {
  mode.value = 'list'
  activeNoteId.value = ''
  draft.value = ''
  await requestLayout()
}

const enterEdit = async (noteId: string, content: string) => {
  mode.value = 'edit'
  activeNoteId.value = noteId
  draft.value = content
  await requestLayout()
  await nextTick()
  textareaEl.value?.focus()
}

const addNote = async () => {
  await enterEdit('', '')
}

const editNote = async (noteId: string, content: string) => {
  await enterEdit(noteId, content)
}

const leaveEdit = async () => {
  await persistDraft()
  if (notes.value.length === 0 && props.showListBack) {
    emit('back')
    return
  }
  await enterList()
}

const saveEdit = async () => {
  await leaveEdit()
}

const backFromEdit = async () => {
  await leaveEdit()
}

const backFromList = () => {
  emit('back')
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
  removeNote(mark, noteId)
  await marker.updateMark(markId, mark)
  currentMark.value = (await marker.getMark(markId)) ?? mark
  syncNotes(currentMark.value)
  emit('changed')
}

watch(
  () => [props.markId, props.startMode] as const,
  ([markId]) => {
    void loadMark(markId)
  },
  { immediate: true },
)

watch(
  [mode, isReady],
  () => {
    if (!isReady.value) {
      return
    }
    emit('modeChange', mode.value)
  },
)

onBeforeUnmount(() => {
  removePointerShield()
  void persistDraft()
})
</script>

<template>
  <div
    data-mark-notes-panel
    class="flex w-full max-h-[min(70vh,480px)] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-md"
    @pointerdown.stop
  >
    <div v-if="isReady" class="grid min-h-10 grid-cols-[1fr_auto_1fr] items-center gap-1 px-3 py-1">
      <div class="flex items-center">
        <Button
          v-if="mode === 'edit' || showListBack"
          type="button"
          size="icon-sm"
          variant="ghost"
          class="size-7"
          :aria-label="t('reader.backToToolbar', 'Back')"
          :title="t('reader.backToToolbar', 'Back')"
          @click.stop="mode === 'edit' ? backFromEdit() : backFromList()"
        >
          <ChevronLeft class="size-4 rtl:-scale-x-100" />
        </Button>
      </div>
      <span class="text-center text-[13px] font-normal leading-[1.4]">{{ title }}</span>
      <div class="flex items-center justify-end">
        <Button
          v-if="mode === 'list'"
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
        <Button
          v-else
          type="button"
          variant="ghost"
          class="h-7 px-2.5 text-[13px] font-normal"
          @click.stop="saveEdit"
        >
          {{ t('reader.saveNote', 'Save') }}
        </Button>
      </div>
    </div>

    <div
      v-if="isReady && mode === 'list'"
      class="flex flex-col gap-2 overflow-auto px-3 pt-1 pb-4"
      :class="THIN_SCROLLBAR_CLASS"
    >
      <p
        v-if="notes.length === 0"
        class="m-0 px-2 py-4 text-center text-[13px] text-muted-foreground"
      >
        {{ t('reader.notesEmpty', 'No notes yet') }}
      </p>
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
              class="size-8 opacity-0 pointer-events-none transition-opacity group-hover:pointer-events-auto group-hover:opacity-50 group-hover:hover:opacity-85 group-focus-within:pointer-events-auto group-focus-within:opacity-50 hover:text-foreground [@media(pointer:coarse)]:pointer-events-auto [@media(pointer:coarse)]:opacity-50"
              :aria-label="t('reader.deleteNote', 'Delete note')"
              :title="t('reader.deleteNote', 'Delete note')"
              @click.stop="deleteNote(note.id)"
            >
              <Trash2 class="size-3.5" />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              class="size-8 opacity-50 hover:text-foreground hover:opacity-85"
              :aria-label="t('reader.editNote', 'Edit')"
              :title="t('reader.editNote', 'Edit')"
              @click.stop="editNote(note.id, note.content)"
            >
              <Pencil class="size-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </div>

    <textarea
      v-else-if="isReady && mode === 'edit'"
      ref="textareaEl"
      v-model="draft"
      class="mx-2.5 mb-2.5 box-border min-h-[88px] max-h-[180px] w-[calc(100%-20px)] resize-none overflow-auto rounded-lg border border-border bg-transparent p-2 font-[inherit] text-sm font-normal leading-normal text-inherit outline-none placeholder:text-muted-foreground"
      :class="THIN_SCROLLBAR_CLASS"
      rows="10"
      :placeholder="t('reader.notePlaceholder', 'Write a note…')"
      spellcheck="true"
      @pointerdown="captureTextareaPointer"
      @lostpointercapture="removePointerShield"
    />
  </div>
</template>
