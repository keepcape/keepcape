<script setup lang="ts">
import { getHostContext } from '@/hostContext'
import { toBookshelfPorts } from '@/bookshelf/IBookshelfPorts'
import type { IEventEmitter } from '@foxycape/core/kernal'
import { nextTick, ref, watch } from 'vue'
import { X } from '@lucide/vue'
import { loadAiReplyLanguage, resolveInuseModelLabel, type AiReplyLanguageDeps } from '@/ai/chat/aiPrefs'
import type { SegmentSummaryGeneratorContextDeps } from '@/ai/summary/useSegmentSummaryGenerator'
import type { LlmModelProviderDeps } from '@/ai/llm'
import StackedChoiceButton from '@/components/reader-chrome/settings/StackedChoiceButton.vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useLocale } from '@/i18n'
import { useWorkspaceStore } from '@/stores'
import { useBookshelfStore } from './useBookshelfStore'

const props = withDefaults(
  defineProps<{
    open?: boolean
    summaryDeps: SegmentSummaryGeneratorContextDeps
    modelDeps: LlmModelProviderDeps
    events: Pick<IEventEmitter, 'emit'>
    replyLanguageDeps: AiReplyLanguageDeps
  }>(),
  { open: true },
)

const emit = defineEmits<{
  close: []
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const shelfPorts = () => toBookshelfPorts(getHostContext())
const workspace = useWorkspaceStore()
const modelLabel = ref('')
const replyLanguageTitle = ref('')

const refreshLabels = async () => {
  try {
    const [model, language] = await Promise.all([
      resolveInuseModelLabel(props.modelDeps, props.events),
      loadAiReplyLanguage(props.replyLanguageDeps),
    ])
    modelLabel.value = model
    replyLanguageTitle.value = language.title || language.code
  } catch {
    modelLabel.value = ''
    replyLanguageTitle.value = ''
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      void refreshLabels()
    }
  },
  { immediate: true },
)

watch(
  () => [workspace.showAiModelSettings, workspace.showAiLanguageSettings],
  ([isModelOpen, isLanguageOpen], prev) => {
    const wasModelOpen = prev?.[0] === true
    const wasLanguageOpen = prev?.[1] === true
    if ((wasModelOpen && !isModelOpen) || (wasLanguageOpen && !isLanguageOpen)) {
      void refreshLabels()
    }
  },
)

const close = () => {
  emit('close')
}

const toggleAutoEnrich = () => {
  bookshelf.setAutoEnrichBookDetails(shelfPorts(), props.summaryDeps, !bookshelf.autoEnrichBookDetails)
}

const originFromEvent = (event: MouseEvent) => {
  const target = event.currentTarget
  if (target instanceof HTMLElement) {
    const rect = target.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  }
  return { x: event.clientX, y: event.clientY }
}

const closeThenOpen = async (open: () => void) => {
  close()
  await nextTick()
  open()
}

const onOpenModelSettings = (event: MouseEvent) => {
  const origin = originFromEvent(event)
  void closeThenOpen(() => workspace.openAiModelSettings(origin))
}

const onOpenLanguageSettings = (event: MouseEvent) => {
  const origin = originFromEvent(event)
  void closeThenOpen(() => workspace.openAiLanguageSettings(origin))
}
</script>

<template>
  <AppModal
    :open="props.open"
    overlay-id="auto-enrich-settings-dialog"
    panel-class="ps-3"
    @close="close"
  >
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        class="absolute end-2 top-2"
        :title="t('reader.close', 'Close')"
        data-id="auto-enrich-settings-close"
        @click="close"
      >
        <X class="size-4" />
      </Button>
      <h2 class="mb-4 pe-8 text-sm font-medium ps-2">
        {{ t('bookshelf.autoEnrichSettings', 'Synopsis settings') }}
      </h2>
      <div class="flex flex-col gap-3">
        <div class="flex items-start gap-3 ps-2">
          <div class="min-w-0 flex-1">
            <p class="text-sm leading-5">
              {{ t('bookshelf.autoEnrichDetails', 'Auto-generate synopsis') }}
            </p>
            <p class="mt-0.5 text-xs leading-4 text-muted-foreground">
              {{ t('bookshelf.autoEnrichHint', 'When you open a book, AI writes the synopsis, the section about the author, and the historical background.') }}
            </p>
          </div>
          <button
            class="-mx-1.5 -mt-1 -mb-1.5 inline-flex h-8 w-12 shrink-0 items-center justify-center"
            type="button"
            data-id="auto-enrich-settings-switch"
            role="switch"
            :aria-checked="bookshelf.autoEnrichBookDetails"
            @click="toggleAutoEnrich"
          >
            <span
              class="pointer-events-none relative h-5 w-9 rounded-full transition-colors"
              :class="bookshelf.autoEnrichBookDetails ? 'bg-primary' : 'bg-muted-foreground/35'"
            >
              <span
                class="absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-[inset-inline-start]"
                :class="bookshelf.autoEnrichBookDetails ? 'start-[calc(100%-1.125rem)]' : 'start-0.5'"
              />
            </span>
          </button>
        </div>
        <StackedChoiceButton
          :label="t('reader.modelConfig', 'Model configuration')"
          :value="modelLabel || t('reader.modelConfig', 'Model configuration')"
          data-id="auto-enrich-settings-model"
          @click="onOpenModelSettings"
        />
        <StackedChoiceButton
          :label="t('reader.replyLanguage', 'Reply language')"
          :value="replyLanguageTitle || t('reader.replyLanguage', 'Reply language')"
          data-id="auto-enrich-settings-language"
          @click="onOpenLanguageSettings"
        />
      </div>
  </AppModal>
</template>
