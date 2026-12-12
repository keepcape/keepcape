<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ChatCompletionContentPart } from 'openai/resources'
import { ChevronDown, ChevronUp } from '@lucide/vue'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import { isImageCitation, type DocumentCitation, type LlmMessage } from '@/ai/chat'
import { getHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { getElementPlainText, toCopyableMarkdown } from './copyableContent'
import ExpandableText from '../panels/ExpandableText.vue'
import MarkdownContent from './MarkdownContent.vue'
import AiMessageMenu from './AiMessageMenu.vue'

const props = defineProps<{
  message: LlmMessage
  generating?: boolean
  showRelatedQuestions?: boolean
  reasoningOpen?: boolean
}>()

const emit = defineEmits<{
  cite: [citation: DocumentCitation, anchor?: HTMLElement]
  retry: [message: LlmMessage]
  regenerate: [message: LlmMessage]
  delete: [message: LlmMessage]
  ask: [question: string]
  'toggle-reasoning': []
}>()

const { t } = useLocale()
const bodyEl = ref<HTMLElement | null>(null)

const isUser = computed(() => props.message.role === 'user')

const storedInputText = computed(() => {
  const input = props.message.input
  if (typeof input === 'string') {
    return input
  }
  return input
    .filter((part): part is ChatCompletionContentPart & { type: 'text' } => part.type === 'text')
    .map((part) => part.text ?? '')
    .join('\n')
})

const displayText = computed(() => {
  if (!isUser.value) {
    return props.message.content || ''
  }
  const displayInput = props.message.contents?.find(
    (part): part is Extract<typeof part, { type: 'user' }> => part.type === 'user',
  )?.displayInput
  if (displayInput?.trim()) {
    return displayInput.trim()
  }
  const input = props.message.input
  if (typeof input === 'string') {
    return input
  }
  return input
    .filter((part): part is ChatCompletionContentPart & { type: 'text' } => part.type === 'text')
    .map((part) => part.text ?? '')
    .join('\n')
})

const leadingSearchText = computed(() => {
  const stored = storedInputText.value
  if (!stored.trim() || stored.trim() === displayText.value.trim()) {
    return ''
  }
  return stored
})

const trailingSearchText = computed(() => {
  const content = props.message.content ?? ''
  if (!content.trim() || content.trim() === displayText.value.trim()) {
    return ''
  }
  return content
})

const quote = computed(() => (isUser.value ? props.message.citations?.[0] : undefined))
const quotePreview = computed(() => (quote.value?.snippet ?? '').replace(/\s+/g, ' ').trim())
const imageCitation = computed(() => (isImageCitation(quote.value) ? quote.value : undefined))

const imageUrls = computed(() => {
  const input = props.message.input
  if (!Array.isArray(input)) {
    return []
  }
  return input
    .filter((part): part is ChatCompletionContentPart & { type: 'image_url' } => part.type === 'image_url')
    .map((part) => part.image_url?.url)
    .filter((url): url is string => !!url)
})

const hasReasoning = computed(() => !!props.message.reasoningContent)
const isGenerating = computed(() => props.message.state === 'generating')
const hasReply = computed(() => !!displayText.value)
const showThinkingBar = computed(() => !isUser.value && (isGenerating.value || hasReasoning.value))
const isThinking = computed(() => isGenerating.value && !hasReply.value)
const displayReasoningContent = computed(() => hasReasoning.value && props.reasoningOpen === true)
const thinkingLabel = computed(() =>
  hasReply.value
    ? t('reader.aiThoughtsCompleted', 'Thoughts completed.')
    : t('reader.aiThinking', 'Thinking…'),
)

const citations = computed(() => props.message.citations ?? [])
const citationById = (id: string) => citations.value.find((item) => item.id === id)
const isAssistantDone = computed(() => !isUser.value && props.message.state === 'done')
const isAssistantError = computed(() => !isUser.value && props.message.state === 'error')
const showMenu = computed(() => isUser.value || isAssistantDone.value)
const showFooter = computed(() => showMenu.value || isAssistantError.value)
const relatedQuestions = computed(() =>
  props.showRelatedQuestions && isAssistantDone.value ? (props.message.relatedQuestions ?? []) : [],
)
const showUserContent = computed(
  () =>
    isUser.value &&
    (imageUrls.value.length > 0 || !!quotePreview.value || !!displayText.value),
)
const showBubble = computed(
  () =>
    !isUser.value &&
    (isAssistantError.value ||
      hasReply.value ||
      imageUrls.value.length > 0 ||
      displayReasoningContent.value),
)

const notify = (message: string) => {
  const notifier =
    ReaderHub.getFocusReader()?.notifier ??
    ReaderHub.getActiveReader()?.notifier ??
    ReaderHub.readers[0]?.notifier
  notifier?.info(message)
}

const toggleReasoning = () => {
  emit('toggle-reasoning')
}

const onCite = (id: string, anchor?: HTMLElement) => {
  const citation = citationById(id)
  if (citation) {
    emit('cite', citation, anchor)
  }
}

const onQuoteClick = () => {
  if (quote.value) {
    emit('cite', quote.value)
  }
}

const copyAsText = async () => {
  const text = bodyEl.value
    ? getElementPlainText(bodyEl.value)
    : displayText.value
  try {
    await getHostContext().clipboard.writeText(text)
    notify(t('reader.copySuccess', 'Copied to clipboard'))
  } catch {
    notify(t('reader.copyFailed', 'Failed to copy'))
  }
}

const copyAsMarkdown = async () => {
  try {
    await getHostContext().clipboard.writeText(
      toCopyableMarkdown(props.message.content || displayText.value),
    )
    notify(t('reader.copySuccess', 'Copied to clipboard'))
  } catch {
    notify(t('reader.copyFailed', 'Failed to copy'))
  }
}
</script>

<template>
  <article
    class="flex flex-col gap-1.5 px-3"
    :class="isUser ? 'items-end' : 'items-start'"
    :data-ai-message-id="message.id"
  >
    <div
      v-if="showThinkingBar"
      class="flex max-w-[100%] items-center gap-1.5 rounded-lg bg-muted px-2.5 py-1.5 text-sm text-muted-foreground"
    >
      <button
        v-if="hasReasoning"
        type="button"
        class="flex items-center gap-1.5 hover:text-foreground"
        @click="toggleReasoning"
      >
        <span :class="{ 'thinking-shimmer': isThinking }">{{ thinkingLabel }}</span>
        <ChevronUp v-if="displayReasoningContent" class="size-4 shrink-0" />
        <ChevronDown v-else class="size-4 shrink-0" />
      </button>
      <span v-else :class="{ 'thinking-shimmer': isThinking }">{{ thinkingLabel }}</span>
    </div>
    <div
      v-if="showUserContent"
      class="flex w-full max-w-full flex-col items-end gap-1.5"
    >
      <div v-if="imageUrls.length" class="flex flex-wrap justify-end gap-1.5">
        <template v-if="imageCitation">
          <button
            v-for="(url, index) in imageUrls"
            :key="`${url}-${index}`"
            type="button"
            class="cursor-pointer border-0 bg-transparent p-0"
            :title="t('reader.jumpToOriginal', 'Go to original')"
            @click="onQuoteClick"
          >
            <img
              :src="url"
              alt=""
              class="max-h-24 max-w-24 rounded-md object-contain"
            >
          </button>
        </template>
        <template v-else>
          <img
            v-for="(url, index) in imageUrls"
            :key="`${url}-${index}`"
            :src="url"
            alt=""
            class="max-h-24 max-w-24 rounded-md object-contain"
          >
        </template>
      </div>
      <div
        v-if="quote && quotePreview"
        class="flex w-fit max-w-[90%] items-stretch gap-1"
      >
        <span class="w-0.75 shrink-0 rounded-full bg-brand-primary/60" aria-hidden="true" />
        <ExpandableText
          :persist-id="`ai-quote:${message.id}`"
          :text="quotePreview"
          :clamp-lines="2"
          class="m-0 min-w-0 max-w-full cursor-pointer rounded-md bg-brand-primary/5 px-1.5 py-0.5 text-start text-[13px] font-normal leading-[1.65] text-muted-foreground"
          @click="onQuoteClick"
        />
      </div>
      <div
        v-if="displayText"
        class="max-w-full break-words whitespace-pre-wrap rounded-2xl bg-muted px-3 py-2 text-foreground"
      >
        <div data-ai-search-text>
          <span v-if="leadingSearchText" class="sr-only">{{ leadingSearchText }}</span>
          <p>{{ displayText }}</p>
          <span v-if="trailingSearchText" class="sr-only">{{ trailingSearchText }}</span>
        </div>
      </div>
    </div>
    <div
      v-else-if="showBubble"
      ref="bodyEl"
      class="max-w-[100%] break-words px-0.5 py-1 text-foreground"
    >
      <div v-if="imageUrls.length" class="mb-1.5 flex flex-wrap gap-1.5">
        <img
          v-for="(url, index) in imageUrls"
          :key="`${url}-${index}`"
          :src="url"
          alt=""
          class="max-h-24 max-w-24 rounded-md object-contain"
        >
      </div>
      <p v-if="isAssistantError" class="text-destructive text-sm">
        {{ message.error || t('reader.aiReplyFailed', 'Failed to generate a reply') }}
      </p>
      <template v-else>
        <div
          v-if="displayReasoningContent"
          class="mb-3 flex flex-col-reverse ps-2.5"
          style="border-inline-start: 2px solid var(--border)"
        >
          <MarkdownContent :content="message.reasoningContent" is-reasoning />
        </div>
        <div data-ai-search-text>
          <span v-if="leadingSearchText" class="sr-only">{{ leadingSearchText }}</span>
          <MarkdownContent
            v-if="displayText"
            :content="displayText"
            @cite="onCite"
          />
          <span v-if="trailingSearchText" class="sr-only">{{ trailingSearchText }}</span>
        </div>
      </template>
    </div>
    <div
      v-if="showFooter"
      class="flex max-w-[100%] items-center gap-2 px-3 text-xs text-muted-foreground"
    >
      <button
        v-if="isAssistantError"
        type="button"
        class="bg-primary text-primary-foreground disabled:pointer-events-none disabled:opacity-50 px-3 py-1 rounded-md"
        :disabled="generating"
        @click="emit('retry', message)"
      >
        {{ t('reader.retry', 'Retry') }}
      </button>
      <AiMessageMenu
        v-else-if="showMenu"
        :align="isUser ? 'end' : 'start'"
        :generating="generating"
        :can-goto-original="!!quote"
        :can-copy-text="!isUser"
        :can-copy-markdown="isAssistantDone"
        :show-regenerate="true"
        @goto="onQuoteClick"
        @copy-text="copyAsText"
        @copy-markdown="copyAsMarkdown"
        @delete="emit('delete', message)"
        @regenerate="emit('regenerate', message)"
      />
    </div>
    <div
      v-if="relatedQuestions.length"
      class="flex max-w-[100%] flex-col items-start gap-2 pt-1"
    >
      <button
        v-for="(question, index) in relatedQuestions"
        :key="`${index}-${question}`"
        type="button"
        class="rounded-xl bg-muted px-2.5 py-1.5 text-start text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        :disabled="generating"
        @click="emit('ask', question)"
      >
        {{ question }}
      </button>
    </div>
  </article>
</template>

<style scoped>
.thinking-shimmer {
  animation: thinking-shimmer 2s ease-in-out infinite;
  background: linear-gradient(
    90deg,
    var(--muted-foreground) 0%,
    var(--muted-foreground) 40%,
    var(--primary) 50%,
    var(--muted-foreground) 60%,
    var(--muted-foreground) 100%
  );
  background-size: 200% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
}

@keyframes thinking-shimmer {
  0% {
    background-position: 200% center;
  }

  100% {
    background-position: -200% center;
  }
}
</style>
