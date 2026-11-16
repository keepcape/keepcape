<script setup lang="ts">
import { computed, ref } from 'vue'
import { Bookmark, Eraser, Image, MoreHorizontal, Pencil, SquarePen } from '@lucide/vue'
import { getNotes, type Mark } from '@/mark/Mark'
import type { IMarker } from '@/mark/IMarker'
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
}>()

const { t } = useLocale()
const menuOpen = ref(false)
const menuRoot = ref<HTMLElement | null>(null)
const { menuEl, menuStyle, menuAbove, rootEl, triggerDir, syncMenuPosition } = useReaderOverlayMenu(menuRoot)

const displayNotes = computed(() =>
  getNotes(props.mark)
    .map((note) => ({
      id: note.id,
      text: note.content.trim(),
    }))
    .filter((note) => note.text),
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
    maxHeight: displayNotes.value.length ? 160 : 120,
  })
}

useHistoryLayer(menuOpen, closeMenu)
useDismissOnOutside({
  isOpen: menuOpen,
  getRoots: () => [menuRoot.value, menuEl.value],
  onDismiss: closeMenu,
})

const displayDate = useDisplayDate(() => props.mark.updatedAt)

const typeIcon = computed(() => {
  if (props.mark.type === 'bookmark') {
    return {
      kind: 'bookmark' as const,
      color:
        props.getMarker()?.getDefaultColor('bookmark') || '#14ae5c',
    }
  }
  if (props.mark.type === 'favorite') {
    return {
      kind: 'favorite' as const,
      color:
        props.getMarker()?.getDefaultColor('favorite') || '#ff5722',
    }
  }
  return null
})

const pageLabel = computed(() => {
  if (props.mark.pageNumber == null) {
    return ''
  }
  return t('reader.markPage', 'Page {page}', { page: props.mark.pageNumber })
})

const gotoMark = async () => {
  emit('navigated')
  await props.getMarker()?.goto(props.mark)
}

const addNote = () => {
  closeMenu()
  emit('openNotes', 'add')
}

const editNote = () => {
  closeMenu()
  emit('openNotes', 'list')
}

const deleteMark = async () => {
  closeMenu()
  const isBookmark = props.mark.type === 'bookmark'
  const isFavorite = props.mark.type === 'favorite'
  await props.getMarker()?.deleteMark(props.mark.markId)
  if (isBookmark) {
    props.reader?.notifier.success(t('reader.bookmarkRemoved', 'Bookmark removed'))
  } else if (isFavorite) {
    props.reader?.notifier.success(t('reader.collectedImageRemoved', 'Collected image removed'))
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
    <div v-if="displayNotes.length" class="flex flex-col gap-2">
      <NoteCard
        v-for="note in displayNotes"
        :key="note.id"
        :persist-id="`mark-note:${mark.markId}:${note.id}`"
        :text="note.text"
        size="sm"
        @resized="emit('resized')"
      />
    </div>
    <MarkQuoteText
      :mark="mark"
      :get-marker="getMarker"
      @click="gotoMark"
      @resized="emit('resized')"
    />
    <div class="flex items-center justify-between gap-2">
      <div class="flex min-w-0 flex-wrap items-center gap-1.5 text-xs leading-4 text-muted-foreground">
        <span v-if="pageLabel">{{ pageLabel }}</span>
        <span v-if="pageLabel && displayDate.label" class="opacity-70">·</span>
        <Bookmark
          v-if="typeIcon?.kind === 'bookmark'"
          class="size-3 shrink-0"
          :style="{ color: typeIcon.color }"
        />
        <Image
          v-else-if="typeIcon?.kind === 'favorite'"
          class="size-3 shrink-0"
          :style="{ color: typeIcon.color }"
        />
        <span v-if="displayDate.label" :title="displayDate.title">{{ displayDate.label }}</span>
      </div>
      <div
        ref="menuRoot"
        class="relative shrink-0"
      >
        <Button
          size="icon-sm"
          :variant="menuOpen ? 'secondary' : 'ghost'"
          type="button"
          class="size-7 text-muted-foreground opacity-90 hover:text-foreground hover:opacity-100 group-hover:opacity-70"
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
              @click.stop="addNote"
            >
              <SquarePen class="size-3.5 shrink-0" />
              {{ t('reader.addNote', 'Add note') }}
            </button>
            <button
              v-if="displayNotes.length"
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
              @click.stop="deleteMark"
            >
              <Eraser class="size-3.5 shrink-0" />
              {{ t('reader.deleteMark', 'Delete annotation') }}
            </button>
          </div>
          </Transition>
        </Teleport>
      </div>
    </div>
  </div>
</template>
