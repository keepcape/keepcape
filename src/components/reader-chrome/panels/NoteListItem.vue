<script lang="ts">
const expandedQuoteIds = new Set<string>()
</script>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { MoreHorizontal, Pencil, Share2, Trash2 } from '@lucide/vue'
import { getNotes, type Mark } from '@/services/mark/Mark'
import { highlightShareRequest, type AnnotationShareRequest } from './annotationShare'
import type { IMarker } from '@/services/mark/IMarker'
import type { Reader } from '@foxycape/core/kernal'
import { Button } from '@/components/ui/button'
import { popFromTriggerClass, useDismissOnOutside, useDisplayDate, useHistoryLayer, useReaderOverlayMenu } from '@/composables'
import { cn } from '@/lib/utils'
import { useLocale } from '@/i18n'
import MarkQuoteText from './MarkQuoteText.vue'
import NoteCard from './NoteCard.vue'

type NotesOpenMode = 'add' | 'list' | 'edit'

const props = defineProps<{
  mark: Mark
  reader?: Reader | null
  getMarker: () => IMarker | undefined
  hideDivider?: boolean
}>()

const emit = defineEmits<{
  deleted: []
  navigated: []
  openNotes: [mode: NotesOpenMode]
  resized: []
  share: [request: AnnotationShareRequest]
}>()

const { t } = useLocale()
const menuOpen = ref(false)
const menuRoot = ref<HTMLElement | null>(null)
const { menuEl, menuStyle, menuAbove, rootEl, triggerDir, syncMenuPosition } = useReaderOverlayMenu(menuRoot)
const quoteOpen = ref(expandedQuoteIds.has(props.mark.markId))
const displayNotes = computed(() => {
  const note = getNotes(props.mark)[0]
  const text = note?.content.trim() ?? ''
  if (!note || !text) {
    return []
  }
  return [{ id: note.id, text }]
})

watch(
  () => props.mark.markId,
  (markId) => {
    quoteOpen.value = expandedQuoteIds.has(markId)
  },
)

const closeMenu = () => {
  menuOpen.value = false
}

const toggleMenu = async () => {
  if (menuOpen.value) {
    closeMenu()
    return
  }
  menuOpen.value = true
  await syncMenuPosition({
    maxHeight: 168,
  })
}

useHistoryLayer(menuOpen, closeMenu)
useDismissOnOutside({
  isOpen: menuOpen,
  getRoots: () => [menuRoot.value, menuEl.value],
  onDismiss: closeMenu,
})

const canExpandQuote = computed(
  () => Boolean(props.mark.text?.trim() || props.mark.thumbnail),
)

const displayDate = useDisplayDate(() => props.mark.updatedAt)

const pageLabel = computed(() => {
  if (props.mark.pageNumber == null) {
    return ''
  }
  return t('reader.markPage', 'Page {page}', { page: props.mark.pageNumber })
})

const persistQuoteOpen = (open: boolean) => {
  if (open) {
    expandedQuoteIds.add(props.mark.markId)
    return
  }
  expandedQuoteIds.delete(props.mark.markId)
}

const toggleQuote = () => {
  quoteOpen.value = !quoteOpen.value
  persistQuoteOpen(quoteOpen.value)
  emit('resized')
}

const gotoMark = async () => {
  await props.getMarker()?.goto(props.mark)
  emit('navigated')
}

const editNote = () => {
  closeMenu()
  emit('openNotes', 'edit')
}

const shareMark = async () => {
  closeMenu()
  await nextTick()
  emit('share', highlightShareRequest(props.mark))
}

const deleteMark = async () => {
  closeMenu()
  const isBookmark = props.mark.type === 'bookmark'
  await props.getMarker()?.deleteMark(props.mark.markId)
  if (isBookmark) {
    props.reader?.notifier.success(t('reader.bookmarkRemoved', 'Bookmark removed'))
  }
  emit('deleted')
}
</script>

<template>
  <div
    :data-menu-open="menuOpen ? 'true' : undefined"
    :class="cn(
      'group relative flex flex-col gap-2.5 px-3 py-2.5 after:pointer-events-none after:absolute after:inset-x-3 after:bottom-0 after:h-[1px] after:bg-border/70',
      menuOpen ? 'z-10' : '',
      hideDivider ? 'after:hidden' : '',
    )"
  >
    <div class="flex flex-col gap-2">
      <NoteCard
        v-for="note in displayNotes"
        :key="note.id"
        :persist-id="`note-list:${mark.markId}:${note.id}`"
        :text="note.text"
        size="lg"
        @resized="emit('resized')"
      />
    </div>
    <MarkQuoteText
      v-if="quoteOpen && canExpandQuote"
      :mark="mark"
      :get-marker="getMarker"
      @click="gotoMark"
      @resized="emit('resized')"
    />
    <div class="flex items-center justify-between gap-2">
      <div class="flex min-w-0 flex-wrap items-center gap-1.5 text-xs leading-4 text-muted-foreground">
        <span v-if="pageLabel">{{ pageLabel }}</span>
        <span v-if="pageLabel && displayDate.label" class="opacity-70">·</span>
        <span v-if="displayDate.label" :title="displayDate.title">{{ displayDate.label }}</span>
      </div>
      <div class="flex shrink-0 items-center gap-0.5">
        <button
          v-if="canExpandQuote"
          type="button"
          class="rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
          @click.stop="toggleQuote"
        >
          {{ quoteOpen
            ? t('reader.collapseDrawline', 'Hide highlight')
            : t('reader.expandDrawline', 'Show highlight') }}
        </button>
        <div
          ref="menuRoot"
          class="relative shrink-0"
        >
          <Button
            size="icon-sm"
            :variant="menuOpen ? 'secondary' : 'ghost'"
            type="button"
            class="size-8 text-muted-foreground opacity-90 hover:text-foreground hover:opacity-100 group-hover:opacity-70"
            :title="t('reader.more', 'More')"
            :aria-label="t('reader.more', 'More')"
            :aria-expanded="menuOpen"
            @click.stop="toggleMenu"
          >
            <MoreHorizontal class="size-3.5" />
          </Button>
          <Teleport
            v-if="rootEl"
            :to="rootEl"
          >
            <Transition name="pop-scale">
            <div
              v-if="menuOpen"
              ref="menuEl"
              :class="popFromTriggerClass(menuAbove)"
              class="z-20 flex min-w-36 flex-col rounded-md border bg-popover p-2.5 gap-2 text-popover-foreground shadow-md"
              data-reader-overlay
              :dir="triggerDir"
              :style="menuStyle"
              role="menu"
            >
              <button
                type="button"
                class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-start text-sm font-normal hover:bg-accent whitespace-nowrap"
                role="menuitem"
                @click.stop="editNote"
              >
                <Pencil class="size-3.5 shrink-0" />
                {{ t('reader.editExistingNote', 'Edit note') }}
              </button>
              <button
                type="button"
                class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-start text-sm font-normal hover:bg-accent whitespace-nowrap"
                role="menuitem"
                @click.stop="shareMark"
              >
                <Share2 class="size-3.5 shrink-0" />
                {{ t('reader.share', 'Share') }}
              </button>
              <button
                type="button"
                class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-start text-sm font-normal hover:bg-accent"
                role="menuitem"
                @click.stop="deleteMark"
              >
                <Trash2 class="size-3.5 shrink-0" />
                {{ t('reader.deleteMark', 'Delete annotation') }}
              </button>
            </div>
            </Transition>
          </Teleport>
        </div>
      </div>
    </div>
  </div>
</template>
