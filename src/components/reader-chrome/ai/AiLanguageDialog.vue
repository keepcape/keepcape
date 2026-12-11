<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { Language } from '@foxycape/core/kernal'
import { Search, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { loadAiReplyLanguage, loadAiReplyLanguages, saveAiReplyLanguage, type AiReplyLanguageDeps } from '@/ai/chat/aiPrefs'

const props = defineProps<{
  replyLanguageDeps: AiReplyLanguageDeps
}>()

const emit = defineEmits<{
  close: []
}>()

const { t } = useLocale()
const languages = ref<Language[]>([])
const currentCode = ref('')
const search = ref('')
const listEl = ref<HTMLElement | null>(null)
const isLoading = ref(false)

const filteredLanguages = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) {
    return languages.value
  }
  return languages.value.filter((lang) => {
    return (
      lang.title?.toLowerCase().includes(keyword) ||
      lang.code?.toLowerCase().includes(keyword) ||
      lang.nativeTitle?.toLowerCase().includes(keyword)
    )
  })
})

const supportsScrollIntoViewCenter = () => {
  return typeof Element !== 'undefined' && typeof Element.prototype.scrollIntoView === 'function'
}

const centerSelectedInList = (list: HTMLElement, selected: HTMLElement) => {
  const listRect = list.getBoundingClientRect()
  const itemRect = selected.getBoundingClientRect()
  list.scrollTop += itemRect.top - listRect.top - list.clientHeight / 2 + itemRect.height / 2
}

const scrollSelectedIntoView = async () => {
  await nextTick()
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve())
  })
  const list = listEl.value
  const selected = list?.querySelector<HTMLElement>('[aria-selected="true"]')
  if (!list || !selected) {
    return
  }
  if (supportsScrollIntoViewCenter()) {
    try {
      selected.scrollIntoView({ block: 'center', inline: 'nearest' })
      return
    } catch {
      // fall through to manual centering
    }
  }
  centerSelectedInList(list, selected)
}

const load = async () => {
  isLoading.value = true
  try {
    const [items, current] = await Promise.all([
      loadAiReplyLanguages(props.replyLanguageDeps),
      loadAiReplyLanguage(props.replyLanguageDeps),
    ])
    languages.value = items
    currentCode.value = current.code
  } finally {
    isLoading.value = false
  }
  await scrollSelectedIntoView()
}

const pick = async (code: string) => {
  const next = await saveAiReplyLanguage(code, props.replyLanguageDeps)
  currentCode.value = next.code
  emit('close')
}

onMounted(() => {
  void load()
})
</script>

<template>
  <div
    class="relative flex max-h-[min(84vh,680px)] w-[min(500px,94vw)] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-lg"
    data-ai-type
    @pointerdown.stop
  >
    <header class="flex h-11 shrink-0 items-center gap-1 border-b px-3">
      <div class="min-w-0 flex-1 truncate px-2 text-sm font-medium">
        {{ t('reader.aiReplyLanguage', 'AI reply language') }}
      </div>
      <Button type="button" size="icon-sm" variant="ghost" @click="emit('close')">
        <X class="size-4" />
      </Button>
    </header>
    <div class="px-4 pb-3 pt-3">
      <label class="flex items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5">
        <Search class="size-3.5 shrink-0 opacity-60" />
        <input
          v-model="search"
          type="search"
          class="min-w-0 flex-1 border-0 bg-transparent text-sm outline-none"
          :placeholder="t('reader.filterLanguage', 'Filter languages')"
          @pointerdown.stop
        />
      </label>
    </div>
    <div
      ref="listEl"
      class="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 pb-4"
      :class="THIN_SCROLLBAR_CLASS"
    >
      <p v-if="isLoading && !languages.length" class="px-2 py-4 text-center text-sm text-muted-foreground">
        {{ t('reader.loading', 'Loading…') }}
      </p>
      <p
        v-else-if="filteredLanguages.length === 0"
        class="m-0 px-2 py-4 text-center text-sm text-muted-foreground"
      >
        {{ t('reader.noLanguageMatches', 'No matching languages') }}
      </p>
      <button
        v-for="lang in filteredLanguages"
        :key="lang.code"
        type="button"
        class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-start text-sm hover:bg-accent"
        :class="lang.code === currentCode ? 'bg-accent' : ''"
        :aria-selected="lang.code === currentCode"
        @click="pick(lang.code)"
      >
        <span class="min-w-0 truncate">{{ lang.title || lang.code }}</span>
        <span
          v-if="lang.nativeTitle && lang.nativeTitle !== lang.title"
          class="shrink-0 text-xs text-muted-foreground"
        >
          {{ lang.nativeTitle }}
        </span>
      </button>
    </div>
  </div>
</template>
