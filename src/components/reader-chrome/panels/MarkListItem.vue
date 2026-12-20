<script setup lang="ts">
import { getHostContext, hasHostContext } from '@/hostContext'
import { computed, nextTick, ref, watch } from 'vue'
import { Baseline, Bookmark, Eraser, Heart, Highlighter, MoreHorizontal, Pencil, Share2, Sparkles, SpellCheck2, SquarePen } from '@lucide/vue'
import type { AiDraft } from '@/ai/chat'
import { createMarkAskAiDraft } from './createMarkAskAiDraft'
import { getNotes, type Mark } from '@/services/mark/Mark'
import { highlightShareRequest, type AnnotationShareRequest } from './annotationShare'
import { getDisplayMarkColor } from '@/components/reader-chrome/mark/markToolbarColors'
import { resolveMarkListColor } from './markListFilter'
import type { IMarker } from '@/services/mark/IMarker'
import type { Reader } from '@foxycape/core/kernal'
import { Button } from '@/components/ui/button'
import { popFromTriggerClass, useDismissOnOutside, useDisplayDate, useHistoryLayer, useReaderOverlayMenu } from '@/composables'
import { cn } from '@/lib/utils'
import { useLocale } from '@/i18n'
import AnnotationDeleteConfirm from './AnnotationDeleteConfirm.vue'
import MarkQuoteText from './MarkQuoteText.vue'
import NoteCard from './NoteCard.vue'

type NotesOpenMode = 'add' | 'list' | 'edit'

const props = defineProps<{
  mark: Mark
  reader?: Reader | null
  getMarker: () => IMarker | undefined
  selecting?: boolean
}>()

const emit = defineEmits<{
  deleted: []
  navigated: []
  openNotes: [mode: NotesOpenMode]
  resized: []
  share: [request: AnnotationShareRequest]
  askAi: [draft: AiDraft]
}>()

const { t } = useLocale()
const menuOpen = ref(false)
const confirmingDelete = ref(false)
const deleting = ref(false)
const menuRoot = ref<HTMLElement | null>(null)
const { menuEl, menuStyle, menuAbove, rootEl, triggerDir, syncMenuPosition } = useReaderOverlayMenu(menuRoot)

const displayNotes = computed(() => {
  const note = getNotes(props.mark)[0]
  const text = note?.content.trim() ?? ''
  if (!note || !text) {
    return []
  }
  return [{ id: note.id, text }]
})

const closeMenu = () => {
  menuOpen.value = false
  confirmingDelete.value = false
}

watch(() => props.selecting, (isSelecting) => {
  if (isSelecting) {
    closeMenu()
  }
})

const toggleMenu = async () => {
  if (menuOpen.value) {
    closeMenu()
    return
  }
  confirmingDelete.value = false
  menuOpen.value = true
  await syncMenuPosition({
    maxHeight: 216,
  })
}

const askDelete = async () => {
  confirmingDelete.value = true
  await syncMenuPosition({ maxHeight: 160 })
}

useHistoryLayer(menuOpen, closeMenu)
useDismissOnOutside({
  isOpen: menuOpen,
  getRoots: () => [menuRoot.value, menuEl.value],
  onDismiss: closeMenu,
})

const displayDate = useDisplayDate(() => props.mark.updatedAt)

const matchesDrawlineStyle = (
  styleName: string,
  kind: 'mark_pen' | 'wavy_line' | 'underline_straight',
) => styleName === kind || styleName.startsWith(`${kind}-`) || styleName.startsWith(`${kind}_`)

const drawlineIconKind = (styleName: string) => {
  if (matchesDrawlineStyle(styleName, 'wavy_line')) {
    return 'wavy_line' as const
  }
  if (matchesDrawlineStyle(styleName, 'underline_straight')) {
    return 'underline_straight' as const
  }
  if (matchesDrawlineStyle(styleName, 'mark_pen')) {
    return 'mark_pen' as const
  }
  return null
}

const typeIcon = computed(() => {
  if (props.mark.type === 'bookmark') {
    return {
      kind: 'bookmark' as const,
      color: getDisplayMarkColor(
        props.getMarker()?.getDefaultColor('bookmark') || '#14ae5c',
      ),
    }
  }
  if (props.mark.type === 'favorite') {
    return {
      kind: 'favorite' as const,
      color: getDisplayMarkColor(
        props.getMarker()?.getDefaultColor('favorite') || '#ff5722',
      ),
    }
  }
  if (props.mark.type === 'drawline') {
    const kind = drawlineIconKind(props.mark.styleName)
    if (!kind) {
      return null
    }
    return {
      kind,
      color: getDisplayMarkColor(resolveMarkListColor(props.mark, props.getMarker())),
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

const openNote = () => {
  closeMenu()
  emit('openNotes', displayNotes.value.length ? 'edit' : 'add')
}

const shareMark = async () => {
  closeMenu()
  await nextTick()
  emit('share', highlightShareRequest(props.mark))
}

const askAi = async () => {
  closeMenu()
  await nextTick()
  const draft = await createMarkAskAiDraft(
    hasHostContext()
      ? { fileVisitor: getHostContext().fileVisitor, globalWorker: getHostContext().globalWorker }
      : undefined,
    props.mark,
    props.reader?.context?.getTitle?.()?.trim() || '',
  )
  if (!draft) {
    props.reader?.notifier?.info(t('reader.noTextToAskAi', 'There is no text to ask AI.'))
    return
  }
  emit('askAi', draft)
}

const deleteMark = async () => {
  if (deleting.value) {
    return
  }
  deleting.value = true
  const isBookmark = props.mark.type === 'bookmark'
  const isFavorite = props.mark.type === 'favorite'
  try {
    await props.getMarker()?.deleteMark(props.mark.markId)
    closeMenu()
    if (isBookmark) {
      props.reader?.notifier.success(t('reader.bookmarkRemoved', 'Bookmark removed'))
    } else if (isFavorite) {
      props.reader?.notifier.success(t('reader.collectedImageRemoved', 'Collected image removed'))
    }
    emit('deleted')
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div
    :data-menu-open="menuOpen ? 'true' : undefined"
    :class="cn('group relative px-2 py-1', menuOpen ? 'z-10' : '')"
  >
    <div class="flex flex-col gap-2.5 rounded-lg bg-muted/25 px-3 py-2.5">
      <div v-if="displayNotes.length" class="flex flex-col gap-2">
        <NoteCard
          v-for="note in displayNotes"
          :key="note.id"
          :persist-id="`mark-note:${mark.markId}:${note.id}`"
          :text="note.text"
          size="sm"
          plain
          @resized="emit('resized')"
        />
      </div>
      <MarkQuoteText
        :mark="mark"
        :get-marker="getMarker"
        plain
        :muted="displayNotes.length > 0"
        :class="displayNotes.length ? 'ps-3' : ''"
        @click="gotoMark"
        @resized="emit('resized')"
      />
      <div class="flex items-center justify-between gap-2">
        <div class="flex min-w-0 flex-wrap items-center gap-1.5 text-xs leading-4 text-muted-foreground">
          <span v-if="pageLabel">{{ pageLabel }}</span>
          <span v-if="pageLabel && displayDate.label" class="opacity-70">·</span>
          <Bookmark
            v-if="typeIcon?.kind === 'bookmark'"
            class="size-3.5 shrink-0"
            :style="{ color: typeIcon.color }"
          />
          <Heart
            v-else-if="typeIcon?.kind === 'favorite'"
            class="size-3.5 shrink-0 fill-current"
            :style="{ color: typeIcon.color }"
          />
          <Highlighter
            v-else-if="typeIcon?.kind === 'mark_pen'"
            class="size-3.5 shrink-0"
            :style="{ color: typeIcon.color }"
          />
          <SpellCheck2
            v-else-if="typeIcon?.kind === 'wavy_line'"
            class="size-3.5 shrink-0"
            :style="{ color: typeIcon.color }"
          />
          <Baseline
            v-else-if="typeIcon?.kind === 'underline_straight'"
            class="size-3.5 shrink-0"
            :style="{ color: typeIcon.color }"
          />
          <span v-if="displayDate.label" :title="displayDate.title">{{ displayDate.label }}</span>
        </div>
        <div
          v-if="!selecting"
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
              :role="confirmingDelete ? 'dialog' : 'menu'"
            >
              <AnnotationDeleteConfirm
                v-if="confirmingDelete"
                :busy="deleting"
                @cancel="closeMenu"
                @confirm="deleteMark"
              />
              <template v-else>
                <button
                  type="button"
                  class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-start text-sm font-normal hover:bg-accent whitespace-nowrap"
                  role="menuitem"
                  @click.stop="openNote"
                >
                  <Pencil v-if="displayNotes.length" class="size-3.5 shrink-0" />
                  <SquarePen v-else class="size-3.5 shrink-0" />
                  {{ displayNotes.length
                    ? t('reader.editExistingNote', 'Edit note')
                    : t('reader.addNote', 'Add note') }}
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
                  class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-start text-sm font-normal hover:bg-accent whitespace-nowrap"
                  role="menuitem"
                  @click.stop="askAi"
                >
                  <Sparkles class="size-3.5 shrink-0" :stroke-width="1.75" />
                  {{ t('reader.askAi', 'Ask AI') }}
                </button>
                <button
                  type="button"
                  class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-start text-sm font-normal hover:bg-accent whitespace-nowrap"
                  role="menuitem"
                  @click.stop="askDelete"
                >
                  <Eraser class="size-3.5 shrink-0" />
                  {{ t('reader.delete', 'Delete') }}
                </button>
              </template>
            </div>
            </Transition>
          </Teleport>
        </div>
      </div>
    </div>
  </div>
</template>
