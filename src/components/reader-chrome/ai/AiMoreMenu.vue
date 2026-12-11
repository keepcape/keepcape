<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { BookOpen, ChevronRight, Languages, MessageCircleMore, MessageCirclePlus, Settings } from '@lucide/vue'
import { loadAiReplyLanguage, resolveInuseModelLabel } from '@/ai/chat/aiPrefs'
import type { ChatServiceContextDeps } from '@/ai/chat/useChatService'
import { useLocale } from '@/i18n'
import StackedChoiceButton from '@/components/reader-chrome/settings/StackedChoiceButton.vue'

const props = defineProps<{
  chatDeps: ChatServiceContextDeps
  showAnalyzeBook?: boolean
  historyOpen?: boolean
}>()

const emit = defineEmits<{
  'new-chat': []
  'open-history': []
  'analyze-book': []
  'open-model': [event: MouseEvent]
  'open-language': [event: MouseEvent]
}>()

const { t } = useLocale()
const modelLabel = ref('')
const replyLanguageTitle = ref('')

const menuItemClass =
  'flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-sm hover:bg-accent'
const menuIconClass = 'size-4 shrink-0'

const refresh = async () => {
  try {
    const deps = props.chatDeps
    const [model, language] = await Promise.all([
      resolveInuseModelLabel({ kv: deps.storage.kv, account: deps.account, locale: deps.locale }, deps.events),
      loadAiReplyLanguage({ httpClient: deps.httpClient, storage: deps.storage, locale: deps.locale }),
    ])
    modelLabel.value = model
    replyLanguageTitle.value = language.title || language.code
  } catch {
    modelLabel.value = ''
    replyLanguageTitle.value = ''
  }
}

onMounted(() => {
  void refresh()
})
</script>

<template>
  <div
    class="flex w-55 flex-col gap-1 rounded-md border bg-popover p-3 shadow-md"
    data-id="ai-more-menu"
    @pointerdown.stop
  >
    <button
      :class="menuItemClass"
      type="button"
      @click="emit('new-chat')"
    >
      <MessageCirclePlus :class="menuIconClass" :stroke-width="2" />
      {{ t('reader.newChat', 'New chat') }}
    </button>
    <button
      :class="[menuItemClass, historyOpen ? 'bg-accent' : '']"
      type="button"
      @click="emit('open-history')"
    >
      <MessageCircleMore :class="menuIconClass" :stroke-width="2" />
      <span class="min-w-0 flex-1 truncate">{{ t('reader.aiChatHistory', 'Chat history') }}</span>
      <ChevronRight class="size-3.5 shrink-0 opacity-70 rtl:-scale-x-100" />
    </button>
    <button
      v-if="showAnalyzeBook"
      :class="menuItemClass"
      type="button"
      @click="emit('analyze-book')"
    >
      <BookOpen :class="menuIconClass" :stroke-width="2" />
      {{ t('reader.analyzeBook', 'Analyze this book') }}
    </button>
    <div class="my-1 h-px bg-border" />
    <StackedChoiceButton
      :label="t('reader.modelConfig', 'Model configuration')"
      :value="modelLabel || t('reader.modelConfig', 'Model configuration')"
      @click="emit('open-model', $event)"
    >
      <template #icon>
        <Settings :class="menuIconClass" :stroke-width="2" />
      </template>
    </StackedChoiceButton>
    <StackedChoiceButton
      :label="t('reader.replyLanguage', 'Reply language')"
      :value="replyLanguageTitle"
      @click="emit('open-language', $event)"
    >
      <template #icon>
        <Languages :class="menuIconClass" :stroke-width="2" />
      </template>
    </StackedChoiceButton>
  </div>
</template>
