<script setup lang="ts">
import type { Reader } from '@foxycape/core/kernal'
import { computed, nextTick, ref } from 'vue'
import { Sparkles, MoreHorizontal, Trash2 } from '@lucide/vue'
import { loadAiReplyLanguage } from '@/ai/chat/aiPrefs'
import { gotoDocumentCitation, getReaderRelatedId } from '@/ai/chat/gotoCitation'
import { Button } from '@/components/ui/button'
import { popFromTriggerClass, useDismissOnOutside, useDisplayDate, useHistoryLayer, useReaderOverlayMenu } from '@/composables'
import { cn } from '@/lib/utils'
import { useLocale } from '@/i18n'
import { useWorkspaceStore } from '@/stores'
import { restoreStoredBookContext } from '@/fulltext-translate/unstuck/collectExplainContext'
import { buildDeeperExplainPrompt } from '@/fulltext-translate/unstuck/explainPassage'
import {
  deleteExplainMark,
  deleteExplainRecord,
} from '@/fulltext-translate/unstuck/explainStore'
import {
  explainMarkToCitation,
  findExplainRecord,
  type ExplainMark,
  type ExplainRecord,
} from '@/fulltext-translate/unstuck/explainMark'
import ExpandableText from './ExpandableText.vue'

const props = defineProps<{
  mark: ExplainMark
  reader: Reader | null
  hideDivider?: boolean
}>()

const emit = defineEmits<{
  deleted: []
  navigated: []
  resized: []
}>()

const { t, language } = useLocale()
const workspace = useWorkspaceStore()
const menuOpen = ref(false)
const menuRoot = ref<HTMLElement | null>(null)
const { menuEl, menuStyle, menuAbove, rootEl, triggerDir, syncMenuPosition } = useReaderOverlayMenu(menuRoot)

const closeMenu = () => {
  menuOpen.value = false
}

const toggleMenu = async () => {
  if (menuOpen.value) {
    closeMenu()
    return
  }
  menuOpen.value = true
  await syncMenuPosition({ maxHeight: 128 })
}

useHistoryLayer(menuOpen, closeMenu)
useDismissOnOutside({
  isOpen: menuOpen,
  getRoots: () => [menuRoot.value, menuEl.value],
  onDismiss: closeMenu,
})

const displayText = computed(() => props.mark.text || '')
const records = computed(() =>
  (props.mark.results ?? []).filter((item) => item.explanation.trim()),
)

const displayDate = useDisplayDate(() => props.mark.updatedAt)

const pageLabel = computed(() => {
  if (props.mark.pageNumber == null) {
    return ''
  }
  return t('reader.markPage', 'Page {page}', { page: props.mark.pageNumber })
})

const hasMultipleRecords = computed(() => records.value.length > 1)

const gotoMark = async () => {
  emit('navigated')
  const simpleId = getReaderRelatedId(props.reader) || props.mark.simpleId
  await gotoDocumentCitation(explainMarkToCitation(props.mark, simpleId))
}

const resolveReplyLanguage = async () => {
  try {
    const replyLanguage = await loadAiReplyLanguage()
    return replyLanguage.code || language.value || 'zh-cn'
  } catch {
    return language.value || 'zh-cn'
  }
}

const onDeeper = async () => {
  closeMenu()
  const book = await restoreStoredBookContext(props.reader, props.mark)
  const brief =
    findExplainRecord(props.mark, 'brief')?.explanation
    || props.mark.results?.find((item) => item.explanation.trim())?.explanation
    || ''
  const simpleId = getReaderRelatedId(props.reader) || props.mark.simpleId
  workspace.openAi({
    text: buildDeeperExplainPrompt({
      passage: props.mark.text,
      language: await resolveReplyLanguage(),
      briefExplanation: brief,
      ...book,
    }),
    citation: explainMarkToCitation(props.mark, simpleId),
    displayInput: t('reader.explainPassageDeeper', 'Learn more'),
    autoSend: true,
  })
}

const onDeleteMark = async () => {
  closeMenu()
  await deleteExplainMark(props.mark.markId, props.reader ?? undefined)
  emit('deleted')
}

const onDeleteRecord = async (record: ExplainRecord) => {
  await deleteExplainRecord(props.mark.markId, record.id, props.reader ?? undefined)
  emit('deleted')
  await nextTick()
  emit('resized')
}
</script>

<template>
  <div
    :data-menu-open="menuOpen ? 'true' : undefined"
    :class="cn(
      'group relative flex flex-col gap-1.5 px-3 py-2.5 after:pointer-events-none after:absolute after:inset-x-3 after:bottom-0 after:h-[1px] after:bg-border/70',
      menuOpen ? 'z-10' : '',
      hideDivider ? 'after:hidden' : '',
    )"
  >
    <ExpandableText
      :persist-id="`explain-source:${mark.markId}`"
      :text="displayText"
      :clamp-lines="2"
      class="m-0 w-fit max-w-full cursor-pointer text-start text-[13px] font-normal leading-normal text-muted-foreground"
      @click="gotoMark"
      @expanded-change="emit('resized')"
    />
    <div v-if="records.length > 0" class="flex flex-col gap-2">
      <div
        v-for="record in records"
        :key="record.id"
        class="group/record flex flex-col gap-0.5"
      >
        <ExpandableText
          :persist-id="`explain-record:${record.id}`"
          :text="record.explanation"
          class="m-0 text-[15px] font-normal leading-[1.55] text-foreground/80"
          @expanded-change="emit('resized')"
        />
        <div
          v-if="hasMultipleRecords"
          class="flex min-h-5 items-center gap-1.5"
        >
          <Button
            type="button"
            size="xs"
            variant="ghost"
            class="h-5 px-1.5 text-xs text-muted-foreground opacity-0 hover:text-destructive group-hover/record:opacity-100 focus-visible:opacity-100"
            :title="t('reader.deleteExplainRecord', 'Delete')"
            :aria-label="t('reader.deleteExplainRecord', 'Delete')"
            @click.stop="onDeleteRecord(record)"
          >
            {{ t('reader.deleteExplainRecord', 'Delete') }}
          </Button>
        </div>
      </div>
    </div>
    <div class="flex items-center justify-between gap-2">
      <div class="flex min-w-0 flex-wrap items-center gap-1.5 text-xs leading-4 text-muted-foreground">
        <span v-if="pageLabel">{{ pageLabel }}</span>
        <span v-if="pageLabel && displayDate.label" class="opacity-70">·</span>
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
              @click.stop="onDeeper"
            >
              <Sparkles class="size-3.5 shrink-0" :stroke-width="1.75" />
              {{ t('reader.explainPassageDeeper', 'Learn more') }}
            </button>
            <button
              type="button"
              class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-start text-sm font-normal hover:bg-accent whitespace-nowrap"
              role="menuitem"
              @click.stop="onDeleteMark"
            >
              <Trash2 class="size-3.5 shrink-0" />
              {{ t('reader.deleteExplain', 'Delete explanation') }}
            </button>
          </div>
          </Transition>
        </Teleport>
      </div>
    </div>
  </div>
</template>
