<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { lastAssistantMessage, orderChatMessages, type DocumentCitation, type LlmMessage } from '@/ai/chat'
import { useLocale } from '@/i18n'
import { SMALL_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import AiEmptyState from './AiEmptyState.vue'
import AiMessage from './AiMessage.vue'
import { clearSearchHighlight, findKeywordRange, highlightRange, scrollRangeIntoView } from './scrollToSearchHit'
import { useAutoScroller } from './useAutoScroller'

const props = defineProps<{
  messages: LlmMessage[]
  loading?: boolean
  generating?: boolean
  emptyHint?: string
  emptyDocument?: { title: string; cover?: string | ArrayBuffer }
}>()

const emit = defineEmits<{
  cite: [citation: DocumentCitation, anchor?: HTMLElement]
  retry: [message: LlmMessage]
  regenerate: [message: LlmMessage]
  delete: [message: LlmMessage]
  ask: [question: string]
  scrolled: [scrolled: boolean]
}>()

const { t } = useLocale()
const scrollerEl = ref<HTMLElement | null>(null)
const { pin, unpin, follow, followThrottled } = useAutoScroller(scrollerEl)
let followHeld = false

const holdFollow = () => {
  followHeld = true
}

const releaseFollow = () => {
  followHeld = false
}

const reportScrolled = () => {
  const el = scrollerEl.value
  emit('scrolled', !!el && el.scrollTop > 0)
}
const orderedMessages = computed(() => orderChatMessages(props.messages))
const lastAssistantId = computed(() => lastAssistantMessage(orderedMessages.value)?.id)
const reasoningOpenById = ref<Record<string, boolean>>({})

const toggleReasoning = (messageId: string) => {
  reasoningOpenById.value = {
    ...reasoningOpenById.value,
    [messageId]: reasoningOpenById.value[messageId] !== true,
  }
}

const activeChatId = computed(() => orderedMessages.value.find((item) => item.chatId)?.chatId ?? '')

watch(
  () => {
    const last = lastAssistantMessage(orderedMessages.value)
    return {
      chatId: activeChatId.value,
      id: last?.id ?? '',
      generating: last?.state === 'generating',
    }
  },
  (current, previous) => {
    const chatChanged = !!previous && current.chatId !== previous.chatId
    if (chatChanged) {
      reasoningOpenById.value = {}
    }
    if (!current.generating || !current.id) {
      return
    }
    const stillStreaming = !chatChanged && previous?.generating === true && previous.id === current.id
    if (stillStreaming) {
      return
    }
    const next = { ...reasoningOpenById.value, [current.id]: true }
    if (!chatChanged && previous?.id && previous.id !== current.id) {
      next[previous.id] = false
    }
    reasoningOpenById.value = next
  },
)

watch(
  () => props.generating,
  (isGenerating) => {
    if (followHeld) {
      return
    }
    if (isGenerating) {
      pin()
      void follow('force')
      return
    }
    void follow()
    unpin()
  },
)

watch(
  () => props.loading,
  (isLoading, wasLoading) => {
    if (followHeld) {
      return
    }
    if (wasLoading && !isLoading) {
      void follow('force')
    }
  },
)

watch(
  () => props.messages.length,
  (length, prevLength) => {
    if (followHeld) {
      return
    }
    if (length > (prevLength ?? 0)) {
      void follow('force')
    }
  },
)

const questionKey = (questions: readonly string[] | undefined) => (questions ?? []).join('\u0000')

watch(
  () => {
    const last = lastAssistantMessage(orderedMessages.value)
    return {
      id: last?.id ?? '',
      content: last?.content ?? '',
      reasoning: last?.reasoningContent ?? '',
      state: last?.state ?? '',
    }
  },
  (current, previous) => {
    if (followHeld || !previous) {
      return
    }
    if (
      current.id === previous.id &&
      current.content === previous.content &&
      current.reasoning === previous.reasoning &&
      current.state === previous.state
    ) {
      return
    }
    void followThrottled()
  },
)

let relatedScrollEpoch = 0

watch(
  () => {
    const last = lastAssistantMessage(orderedMessages.value)
    return {
      id: last?.id ?? '',
      questions: last?.relatedQuestions ?? [],
    }
  },
  async (current, previous) => {
    if (followHeld || !previous || current.id !== previous.id) {
      return
    }
    const nextKey = questionKey(current.questions)
    if (!nextKey || nextKey === questionKey(previous.questions)) {
      return
    }
    const epoch = ++relatedScrollEpoch
    const savedTop = readScrollTop()
    await nextTick()
    if (epoch !== relatedScrollEpoch) {
      return
    }
    writeScrollTop(savedTop)
  },
)

const scrollToStart = async () => {
  await nextTick()
  const el = scrollerEl.value
  if (!el) {
    return
  }
  el.scrollTop = 0
  reportScrolled()
}

const scrollToHit = async (messageId: string, keyword: string, occurrence: number) => {
  await nextTick()
  const scroller = scrollerEl.value
  if (!scroller) {
    return false
  }
  const message = scroller.querySelector(`[data-ai-message-id="${CSS.escape(messageId)}"]`)
  if (!(message instanceof HTMLElement)) {
    clearSearchHighlight()
    return false
  }
  const scrollMessageToTop = () => {
    const top = message.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
    scroller.scrollTo({ top: Math.max(0, top - 8) })
    reportScrolled()
  }
  const textRoot = message.querySelector('[data-ai-search-text]')
  const root = textRoot instanceof HTMLElement ? textRoot : message
  const range = findKeywordRange(root, keyword, occurrence)
  if (!range) {
    clearSearchHighlight()
    scrollMessageToTop()
    return false
  }
  const scrolled = scrollRangeIntoView(scroller, range)
  if (!scrolled) {
    scrollMessageToTop()
  }
  highlightRange(range)
  reportScrolled()
  return scrolled
}

const readScrollTop = () => scrollerEl.value?.scrollTop ?? 0

const writeScrollTop = (top: number) => {
  const el = scrollerEl.value
  if (!el) {
    return
  }
  el.scrollTop = top
  reportScrolled()
}

defineExpose({
  holdFollow,
  releaseFollow,
  scrollToStart,
  scrollToHit,
  clearSearchHighlight,
  readScrollTop,
  writeScrollTop,
})

onMounted(() => {
  void nextTick(reportScrolled)
})
</script>

<template>
  <div
    ref="scrollerEl"
    :class="[SMALL_SCROLLBAR_CLASS, 'ai-message-scroller flex min-h-0 flex-1 flex-col overflow-y-auto py-3']"
    @scroll.passive="reportScrolled"
  >
    <div
      v-if="loading"
      class="px-3 text-sm text-muted-foreground"
    >
      {{ t('reader.loading', 'Loading…') }}
    </div>
    <div
      v-else-if="messages.length === 0"
      class="flex min-h-0 flex-1 items-center justify-center"
    >
      <AiEmptyState
        v-if="emptyDocument"
        :title="emptyDocument.title"
        :cover="emptyDocument.cover"
      />
      <p
        v-else
        class="px-3 text-center text-sm text-muted-foreground"
      >
        {{ emptyHint || t('reader.aiEmptyHint', 'Answers from the book — accurate, no hallucinations') }}
      </p>
    </div>
    <div
      v-else
      class="mx-auto flex w-full max-w-[800px] flex-col gap-3 px-2"
    >
      <p class="px-3 text-center text-xs text-muted-foreground">
        {{ t('reader.generatedByAi', 'Replies are generated by AI') }}
      </p>
      <AiMessage
        v-for="message in orderedMessages"
        :key="message.id"
        :message="message"
        :generating="generating"
        :reasoning-open="reasoningOpenById[message.id] === true"
        :show-related-questions="message.id === lastAssistantId && message.state === 'done'"
        @cite="(citation, anchor) => emit('cite', citation, anchor)"
        @retry="emit('retry', $event)"
        @regenerate="emit('regenerate', $event)"
        @delete="emit('delete', $event)"
        @ask="emit('ask', $event)"
        @toggle-reasoning="toggleReasoning(message.id)"
      />
    </div>
  </div>
</template>

<style>
.ai-message-scroller,
.ai-message-scroller * {
  overflow-anchor: none;
}

::highlight(ai-search-hit) {
  background-color: rgba(255,140,0,0.65);
  color: inherit;
}
</style>
