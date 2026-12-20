<script setup lang="ts">
import type { Reader } from '@foxycape/core/kernal'
import { computed, nextTick, ref, watch } from 'vue'
import { Sparkles, MoreHorizontal, Share2, Trash2 } from '@lucide/vue'
import type { AiTranslatorContextDeps } from '@/services/translator'
import { loadAiReplyLanguage } from '@/ai/chat/aiPrefs'
import { gotoDocumentCitation, getReaderRelatedId } from '@/ai/chat/gotoCitation'
import { Button } from '@/components/ui/button'
import { placeMenuAtTriggerStart, popFromTriggerClass, useDismissOnOutside, useDisplayDate, useHistoryLayer, useReaderOverlayMenu } from '@/composables'
import { cn } from '@/lib/utils'
import { useLocale } from '@/i18n'
import { getHostContext, hasHostContext } from '@/hostContext'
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
  visibleExplainRecords,
  type ExplainMark,
  type ExplainRecord,
} from '@/fulltext-translate/unstuck/explainMark'
import { explainShareRequest, type AnnotationShareRequest } from './annotationShare'
import AnnotationDeleteConfirm from './AnnotationDeleteConfirm.vue'
import ExpandableText from './ExpandableText.vue'

const props = defineProps<{
  translatorDeps: AiTranslatorContextDeps
  mark: ExplainMark
  reader: Reader | null
  hideDivider?: boolean
  selecting?: boolean
}>()

const emit = defineEmits<{
  deleted: []
  navigated: []
  resized: []
  share: [request: AnnotationShareRequest]
}>()

const { t, language } = useLocale()
const workspace = useWorkspaceStore()
const unstuckPorts = () =>
  hasHostContext()
    ? { storage: getHostContext().storage, owner: getHostContext().owner }
    : undefined
const menuOpen = ref(false)
const confirmingDelete = ref(false)
const deleting = ref(false)
const menuRoot = ref<HTMLElement | null>(null)
const recordConfirmId = ref<string | null>(null)
const recordTrigger = ref<HTMLElement | null>(null)
const recordMenuOpen = computed(() => recordConfirmId.value !== null)
const { menuEl, menuStyle, menuAbove, rootEl, triggerDir, syncMenuPosition } = useReaderOverlayMenu(menuRoot)
const {
  menuEl: recordMenuEl,
  menuStyle: recordMenuStyle,
  menuAbove: recordMenuAbove,
  rootEl: recordRootEl,
  triggerDir: recordTriggerDir,
  syncMenuPosition: syncRecordMenuPosition,
} = useReaderOverlayMenu(recordTrigger)

const closeRecordConfirm = () => {
  recordConfirmId.value = null
  recordTrigger.value = null
}

const closeMenu = () => {
  menuOpen.value = false
  confirmingDelete.value = false
}

watch(() => props.selecting, (isSelecting) => {
  if (isSelecting) {
    closeMenu()
    closeRecordConfirm()
  }
})

const toggleMenu = async () => {
  if (menuOpen.value) {
    closeMenu()
    return
  }
  closeRecordConfirm()
  confirmingDelete.value = false
  menuOpen.value = true
  await syncMenuPosition({ maxHeight: 176 })
}

const askDelete = async () => {
  confirmingDelete.value = true
  await syncMenuPosition({ maxHeight: 180 })
}

useHistoryLayer(menuOpen, closeMenu)
useHistoryLayer(recordMenuOpen, closeRecordConfirm)
useDismissOnOutside({
  isOpen: menuOpen,
  getRoots: () => [menuRoot.value, menuEl.value],
  onDismiss: closeMenu,
})
useDismissOnOutside({
  isOpen: recordMenuOpen,
  getRoots: () => [recordTrigger.value, recordMenuEl.value],
  onDismiss: closeRecordConfirm,
})

const displayText = computed(() => props.mark.text || '')
const records = computed(() => visibleExplainRecords(props.mark))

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
    const deps = props.translatorDeps
    const replyLanguage = await loadAiReplyLanguage({
      httpClient: deps.httpClient,
      storage: deps.storage,
      locale: deps.locale,
    })
    return replyLanguage.code || language.value
  } catch {
    return language.value
  }
}

const onDeeper = async () => {
  closeMenu()
  const book = await restoreStoredBookContext(unstuckPorts(), props.reader, props.mark)
  const simpleId = getReaderRelatedId(props.reader) || props.mark.simpleId
  workspace.openAi({
    text: buildDeeperExplainPrompt({
      passage: props.mark.text,
      language: await resolveReplyLanguage(),
      uiLanguage: language.value,
      cardExplanation: findExplainRecord(props.mark)?.explanation
        ?? visibleExplainRecords(props.mark)[0]?.explanation,
      ...book,
    }),
    citation: explainMarkToCitation(props.mark, simpleId),
    displayInput: t('reader.explainPassageDeeper', 'Learn more'),
    autoSend: true,
    deeperKind: 'explain',
  })
}

const shareMark = async () => {
  closeMenu()
  await nextTick()
  emit('share', explainShareRequest(props.mark))
}

const onDeleteMark = async () => {
  if (deleting.value) {
    return
  }
  deleting.value = true
  try {
    await deleteExplainMark(unstuckPorts(), props.mark.markId, props.reader ?? undefined)
    closeMenu()
    emit('deleted')
  } finally {
    deleting.value = false
  }
}

const askDeleteRecord = async (record: ExplainRecord, event: MouseEvent) => {
  closeMenu()
  recordTrigger.value = event.currentTarget as HTMLElement
  recordConfirmId.value = record.id
  await syncRecordMenuPosition({ maxHeight: 180 })
  const trigger = recordTrigger.value
  const root = recordRootEl.value
  const menu = recordMenuEl.value
  if (!trigger || !root || !menu) {
    return
  }
  recordMenuStyle.value = placeMenuAtTriggerStart(
    recordMenuStyle.value,
    trigger,
    root,
    menu.offsetWidth,
    recordTriggerDir.value === 'rtl',
  )
}

const onDeleteRecord = async () => {
  if (deleting.value) {
    return
  }
  const record = records.value.find((item) => item.id === recordConfirmId.value)
  if (!record) {
    closeRecordConfirm()
    return
  }
  deleting.value = true
  try {
    await deleteExplainRecord(unstuckPorts(), props.mark.markId, record.id, props.reader ?? undefined)
    closeRecordConfirm()
    emit('deleted')
    await nextTick()
    emit('resized')
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div
    :data-menu-open="menuOpen || recordMenuOpen ? 'true' : undefined"
    :class="cn(
      'group relative flex flex-col gap-1.5 px-3 py-2.5 after:pointer-events-none after:absolute after:inset-x-3 after:bottom-0 after:h-[1px] after:bg-border/70',
      menuOpen || recordMenuOpen ? 'z-10' : '',
      hideDivider ? 'after:hidden' : '',
    )"
  >
    <div class="flex w-fit max-w-full items-stretch gap-2">
      <span class="w-0.75 shrink-0 rounded-full bg-brand-primary/80" aria-hidden="true" />
      <ExpandableText
        :persist-id="`explain-source:${mark.markId}`"
        :text="displayText"
        :clamp-lines="2"
        class="m-0 max-w-full cursor-pointer rounded-md bg-brand-primary/5 px-1.5 py-0.5 text-start text-[13px] font-normal leading-[1.65] text-muted-foreground"
        @click="gotoMark"
        @expanded-change="emit('resized')"
      />
    </div>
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
            class="-my-1.5 h-8 px-1.5 text-xs text-muted-foreground hover:text-destructive focus-visible:opacity-100"
            :class="recordConfirmId === record.id
              ? 'text-destructive opacity-100'
              : 'opacity-0 group-hover/record:opacity-100'"
            :title="t('reader.delete', 'Delete')"
            :aria-label="t('reader.delete', 'Delete')"
            @click.stop="askDeleteRecord(record, $event)"
          >
            <Trash2 class="size-3" />
            {{ t('reader.delete', 'Delete') }}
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
              @confirm="onDeleteMark"
            />
            <template v-else>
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
                @click.stop="shareMark"
              >
                <Share2 class="size-3.5 shrink-0" />
                {{ t('reader.share', 'Share') }}
              </button>
              <button
                type="button"
                class="flex items-center gap-2 rounded-sm px-2 py-1.5 text-start text-sm font-normal hover:bg-accent whitespace-nowrap"
                role="menuitem"
                @click.stop="askDelete"
              >
                <Trash2 class="size-3.5 shrink-0" />
                {{ t('reader.delete', 'Delete') }}
              </button>
            </template>
          </div>
          </Transition>
        </Teleport>
        <Teleport
          v-if="recordRootEl"
          :to="recordRootEl"
        >
          <Transition name="pop-scale">
            <div
              v-if="recordMenuOpen"
              ref="recordMenuEl"
              :class="popFromTriggerClass(recordMenuAbove, 'start')"
              class="z-20 flex flex-col rounded-md border bg-popover p-2.5 text-popover-foreground shadow-md"
              data-reader-overlay
              :dir="recordTriggerDir"
              :style="recordMenuStyle"
              role="dialog"
            >
              <AnnotationDeleteConfirm
                :busy="deleting"
                @cancel="closeRecordConfirm"
                @confirm="onDeleteRecord"
              />
            </div>
          </Transition>
        </Teleport>
      </div>
    </div>
  </div>
</template>
