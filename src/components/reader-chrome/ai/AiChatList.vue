<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Search, Trash2 } from '@lucide/vue'
import { DynamicScroller, DynamicScrollerItem } from 'vue-virtual-scroller'
import 'vue-virtual-scroller/index.css'
import { resolveShelfBookTitle } from '@/ai/bookIdentity'
import type { LlmChat } from '@/ai/chat'
import { useChatService } from '@/ai/chat/useChatService'
import { getHostContext } from '@/hostContext'
import { Button } from '@/components/ui/button'
import AnnotationDeleteConfirm from '@/components/reader-chrome/panels/AnnotationDeleteConfirm.vue'
import { useDismissOnOutside, useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { formatDisplayDate } from '@/lib/formatDisplayDate'
import type { LlmMessageSearchHit } from '@/storage/ILlmChatStorage'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'

const chatService = () => {
  const { apiClient, account, aiQuota, storage, crypto, locale, events, owner } = getHostContext()
  return useChatService({
    apiClient,
    account,
    aiQuota,
    storage,
    crypto,
    locale,
    events,
    owner,
  })
}

const props = defineProps<{
  simpleId?: string
  currentChatId?: string
  visible?: boolean
}>()

const emit = defineEmits<{
  select: [chat: LlmChat]
  'select-hit': [payload: {
    chat: LlmChat
    messageId: string
    occurrence: number
    keyword: string
    index: number
    hits: { chat: LlmChat; messageId: string; occurrence: number }[]
  }]
  deleted: [chatId: string]
  'search-dismiss': []
}>()

type ChatFilter = 'all' | 'current'
type HistoryChatRow = { id: string; type: 'chat'; chat: LlmChat }
type HistoryHeaderRow = { id: string; type: 'header'; chat: LlmChat; title: string }
type HistoryHitRow = { id: string; type: 'hit'; chat: LlmChat; hit: LlmMessageSearchHit }
type HistoryRow = HistoryChatRow | HistoryHeaderRow | HistoryHitRow

const ITEM_MIN_SIZE = 80
const SCROLL_BUFFER = 400

const { t, language } = useLocale()
const keyword = ref('')
const isSearchOpen = ref(false)
const searchInputEl = ref<HTMLInputElement | null>(null)
const filter = ref<ChatFilter>(props.simpleId ? 'current' : 'all')
const cache = ref<Record<ChatFilter, LlmChat[] | null>>({ all: null, current: null })
const hitCache = ref<Record<ChatFilter, LlmMessageSearchHit[]>>({ all: [], current: [] })
const shelfTitles = ref<Record<string, string>>({})
const requestSeq: Record<ChatFilter, number> = { all: 0, current: 0 }
const pendingDelete = ref<LlmChat | null>(null)
const isDeleting = ref(false)
const listRoot = ref<HTMLElement | null>(null)
const deleteTrigger = ref<HTMLElement | null>(null)
const deleteMenuEl = ref<HTMLElement | null>(null)
const deleteMenuStyle = ref<Record<string, string>>({})
const replyCounts = ref<Record<string, number>>({})
const scrollerRef = ref<{ $el?: Element } | null>(null)
let savedScroll = 0

const activeList = computed(() => cache.value[filter.value])
const searching = computed(() => Boolean(keyword.value.trim()))

const chatTitle = (chat: LlmChat) => chat.title?.trim() || t('reader.untitledChat', 'Untitled chat')

const rows = computed<HistoryRow[]>(() => {
  const chats = activeList.value
  if (!chats) {
    return []
  }
  if (!searching.value) {
    return chats.map((chat) => ({ id: chat.id, type: 'chat' as const, chat }))
  }
  const grouped = new Map<string, LlmMessageSearchHit[]>()
  for (const hit of hitCache.value[filter.value]) {
    const list = grouped.get(hit.chatId)
    if (list) {
      list.push(hit)
    } else {
      grouped.set(hit.chatId, [hit])
    }
  }
  const next: HistoryRow[] = []
  for (const chat of chats) {
    next.push({
      id: `header:${chat.id}`,
      type: 'header',
      chat,
      title: chatTitle(chat),
    })
    const hits = [...(grouped.get(chat.id) ?? [])].sort((left, right) => {
      const created = (left.createdAt ?? 0) - (right.createdAt ?? 0)
      if (created !== 0) {
        return created
      }
      if (left.messageId !== right.messageId) {
        return left.messageId.localeCompare(right.messageId)
      }
      return left.occurrence - right.occurrence
    })
    for (const hit of hits) {
      next.push({
        id: `hit:${hit.messageId}:${hit.occurrence}`,
        type: 'hit',
        chat,
        hit,
      })
    }
  }
  return next
})

const orderedHitTargets = computed(() =>
  rows.value.flatMap((row) =>
    row.type === 'hit'
      ? [{ chat: row.chat, messageId: row.hit.messageId, occurrence: row.hit.occurrence }]
      : [],
  ),
)

const rowSizeDependencies = (row: HistoryRow) => {
  if (row.type === 'chat') {
    return [row.chat.title, row.chat.updatedAt, row.chat.scope.simpleIds.join('\n'), replyCounts.value[row.chat.id] ?? 0]
  }
  if (row.type === 'header') {
    return [row.title]
  }
  return [row.hit.snippet, row.hit.occurrence]
}

const scrollElement = () => {
  const el = scrollerRef.value?.$el
  return el instanceof HTMLElement ? el : null
}

const rememberScroll = () => {
  savedScroll = scrollElement()?.scrollTop ?? savedScroll
}

const restoreScroll = () => {
  const apply = () => {
    const el = scrollElement()
    if (el) {
      el.scrollTop = savedScroll
    }
  }
  void nextTick(() => {
    apply()
    requestAnimationFrame(apply)
  })
}

const resetSearch = () => {
  if (!isSearchOpen.value && keyword.value === '') {
    return
  }
  isSearchOpen.value = false
  keyword.value = ''
}

const toggleSearch = async () => {
  if (isSearchOpen.value) {
    resetSearch()
    emit('search-dismiss')
    return
  }
  isSearchOpen.value = true
  await nextTick()
  searchInputEl.value?.focus()
}

defineExpose({ resetSearch })

const documentLabel = (simpleId: string) => shelfTitles.value[simpleId]?.trim() ?? ''

const rememberShelfTitles = async (chats: LlmChat[]) => {
  const ids = [...new Set(chats.flatMap((item) => item.scope.simpleIds).filter(Boolean))]
  const next = { ...shelfTitles.value }
  await Promise.all(
    ids.map(async (simpleId) => {
      if (Object.prototype.hasOwnProperty.call(next, simpleId)) {
        return
      }
      next[simpleId] = (await resolveShelfBookTitle(simpleId)) ?? ''
    }),
  )
  shelfTitles.value = { ...shelfTitles.value, ...next }
}

const emptyText = computed(() => {
  if (keyword.value.trim()) {
    return t('reader.aiChatSearchEmpty', 'No chats match the search')
  }
  return t('reader.aiChatListEmpty', 'No chats yet')
})

const formatTime = (value: number) => {
  if (!value) {
    return { label: '', title: '' }
  }
  return formatDisplayDate(value, {
    locale: language.value,
    todayLabel: t('reader.dateToday', 'Today'),
    yesterdayLabel: t('reader.dateYesterday', 'Yesterday'),
  })
}

const snippetParts = (snippet: string) => {
  const query = keyword.value.trim()
  if (!query) {
    return [{ text: snippet, match: false }]
  }
  const lower = snippet.toLowerCase()
  const needle = query.toLowerCase()
  const parts: { text: string; match: boolean }[] = []
  let from = 0
  while (from < snippet.length) {
    const index = lower.indexOf(needle, from)
    if (index < 0) {
      parts.push({ text: snippet.slice(from), match: false })
      break
    }
    if (index > from) {
      parts.push({ text: snippet.slice(from, index), match: false })
    }
    parts.push({ text: snippet.slice(index, index + needle.length), match: true })
    from = index + needle.length
  }
  return parts.filter((part) => part.text.length > 0)
}

const isCurrentRequest = (key: ChatFilter, seq: number, keywordSnapshot: string) =>
  seq === requestSeq[key] && keyword.value.trim() === keywordSnapshot

const load = async (key: ChatFilter) => {
  if (key === 'current' && !props.simpleId) {
    return
  }
  const seq = ++requestSeq[key]
  const keywordSnapshot = keyword.value.trim()
  const simpleId = key === 'current' ? props.simpleId : undefined
  try {
    const service = await chatService()
    const result = await service.search({ keyword: keywordSnapshot }, simpleId)
    if (!isCurrentRequest(key, seq, keywordSnapshot)) {
      return
    }
    await rememberShelfTitles(result.chats)
    if (!isCurrentRequest(key, seq, keywordSnapshot)) {
      return
    }
    cache.value = { ...cache.value, [key]: result.chats }
    hitCache.value = { ...hitCache.value, [key]: result.hits ?? [] }
    const counts = await service.countAssistantReplies(result.chats.map((chat) => chat.id))
    if (!isCurrentRequest(key, seq, keywordSnapshot)) {
      return
    }
    replyCounts.value = { ...replyCounts.value, ...counts }
  } catch {
    if (!isCurrentRequest(key, seq, keywordSnapshot) || cache.value[key] !== null) {
      return
    }
    cache.value = { ...cache.value, [key]: [] }
    hitCache.value = { ...hitCache.value, [key]: [] }
  }
}

const showFilter = (next: ChatFilter) => {
  if (filter.value === next) {
    return
  }
  filter.value = next
  void load(next)
}

const removeChat = async (chat: LlmChat) => {
  const service = await chatService()
  await service.deleteChat(chat.id)
  const withoutChat = (list: LlmChat[] | null) => list?.filter((item) => item.id !== chat.id) ?? null
  const withoutHits = (list: LlmMessageSearchHit[]) => list.filter((item) => item.chatId !== chat.id)
  cache.value = {
    all: withoutChat(cache.value.all),
    current: withoutChat(cache.value.current),
  }
  hitCache.value = {
    all: withoutHits(hitCache.value.all),
    current: withoutHits(hitCache.value.current),
  }
  emit('deleted', chat.id)
}

const replyCount = (chatId: string) => replyCounts.value[chatId] ?? 0

const searchResultCount = (key: ChatFilter) => {
  if (!searching.value || cache.value[key] === null) {
    return 0
  }
  return hitCache.value[key].length
}

const placeDeleteMenu = () => {
  const trigger = deleteTrigger.value
  const root = listRoot.value
  if (!trigger || !root) {
    return
  }
  const triggerRect = trigger.getBoundingClientRect()
  const rootRect = root.getBoundingClientRect()
  const menuHeight = deleteMenuEl.value?.offsetHeight ?? 88
  const spaceBelow = rootRect.bottom - triggerRect.bottom
  const openAbove = spaceBelow < menuHeight + 8 && triggerRect.top - rootRect.top > spaceBelow
  const top = openAbove
    ? triggerRect.top - rootRect.top - menuHeight - 4
    : triggerRect.bottom - rootRect.top + 4
  deleteMenuStyle.value = {
    position: 'absolute',
    top: `${Math.max(4, top)}px`,
    insetInlineEnd: `${Math.max(4, rootRect.right - triggerRect.right)}px`,
    zIndex: '30',
  }
}

const syncDeleteMenu = async () => {
  await nextTick()
  placeDeleteMenu()
  await nextTick()
  placeDeleteMenu()
}

const askRemove = (chat: LlmChat, event: MouseEvent) => {
  const target = event.currentTarget
  deleteTrigger.value = target instanceof HTMLElement ? target : null
  pendingDelete.value = chat
  void syncDeleteMenu()
}

const cancelRemove = () => {
  if (isDeleting.value) {
    return
  }
  pendingDelete.value = null
  deleteTrigger.value = null
}

useDismissOnOutside({
  isOpen: () => pendingDelete.value !== null,
  getRoots: () => [deleteTrigger.value, deleteMenuEl.value],
  onDismiss: cancelRemove,
})

const confirmRemove = async () => {
  const chat = pendingDelete.value
  if (!chat || isDeleting.value) {
    return
  }
  isDeleting.value = true
  try {
    await removeChat(chat)
    pendingDelete.value = null
  } finally {
    isDeleting.value = false
  }
}

const selectHit = (row: HistoryHitRow) => {
  const hits = orderedHitTargets.value
  const index = hits.findIndex(
    (item) =>
      item.chat.id === row.chat.id &&
      item.messageId === row.hit.messageId &&
      item.occurrence === row.hit.occurrence,
  )
  emit('select-hit', {
    chat: row.chat,
    messageId: row.hit.messageId,
    occurrence: row.hit.occurrence,
    keyword: keyword.value.trim(),
    index,
    hits,
  })
}

useHistoryLayer(
  () => pendingDelete.value !== null,
  cancelRemove,
)

watch(keyword, () => {
  requestSeq.all += 1
  requestSeq.current += 1
  cache.value = { all: null, current: null }
  hitCache.value = { all: [], current: [] }
  void load('all')
  if (props.simpleId) {
    void load('current')
  }
})

watch(
  () => props.simpleId,
  (simpleId, previousId) => {
    requestSeq.current += 1
    cache.value = { ...cache.value, current: null }
    hitCache.value = { ...hitCache.value, current: [] }
    if (!simpleId && filter.value === 'current') {
      filter.value = 'all'
      void load('all')
      return
    }
    if (simpleId && !previousId) {
      filter.value = 'current'
    }
    void load(filter.value)
    if (simpleId && filter.value !== 'current') {
      void load('current')
    }
  },
)

watch(
  () => props.visible,
  (visible, previous) => {
    if (previous && !visible) {
      rememberScroll()
      return
    }
    if (visible && previous === false) {
      void load(filter.value).then(() => {
        restoreScroll()
      })
    }
  },
)

onMounted(() => {
  void load('all')
  if (props.simpleId) {
    void load('current')
  }
})
</script>

<template>
  <div ref="listRoot" class="relative flex min-h-0 flex-1 flex-col bg-card" data-ai-chat-history>
    <div class="flex shrink-0 flex-col border-b">
      <div class="flex items-center gap-2 px-2 py-2">
        <button
          type="button"
          class="relative h-7 rounded-md px-2 text-xs"
          :class="filter === 'all' ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:bg-muted'"
          @click="showFilter('all')"
        >
          {{ t('reader.aiChatFilterAll', 'All') }}
          <span
            v-if="searchResultCount('all') > 0"
            class="absolute -end-1.5 -top-1.5 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 text-primary-foreground tabular-nums"
          >
            {{ searchResultCount('all') }}
          </span>
        </button>
        <button
          v-if="simpleId"
          type="button"
          class="relative h-7 rounded-md px-2 text-xs"
          :class="filter === 'current' ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:bg-muted'"
          @click="showFilter('current')"
        >
          {{ t('reader.aiChatFilterCurrent', 'This document') }}
          <span
            v-if="searchResultCount('current') > 0"
            class="absolute -end-1.5 -top-1.5 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 text-primary-foreground tabular-nums"
          >
            {{ searchResultCount('current') }}
          </span>
        </button>
        <Button
          type="button"
          size="icon-sm"
          :variant="isSearchOpen || Boolean(keyword.trim()) ? 'secondary' : 'ghost'"
          class="ms-auto text-muted-foreground"
          :title="t('reader.search', 'Search')"
          :aria-label="t('reader.search', 'Search')"
          :aria-expanded="isSearchOpen"
          @click="toggleSearch"
        >
          <Search class="size-4" />
        </Button>
      </div>
      <div v-if="isSearchOpen" class="px-2 pb-2">
        <div class="relative">
          <Search class="pointer-events-none absolute start-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            ref="searchInputEl"
            v-model="keyword"
            type="search"
            class="h-8 w-full rounded-md border border-input bg-background pe-2 ps-7 text-sm outline-none"
            :placeholder="t('reader.search', 'Search')"
          />
        </div>
      </div>
    </div>
    <div class="relative flex min-h-0 flex-col overflow-hidden">
      <p v-if="activeList === null" class="px-3 py-2 text-sm text-muted-foreground">
        {{ t('reader.loading', 'Loading…') }}
      </p>
      <p v-else-if="rows.length === 0" class="px-3 py-2 text-sm text-muted-foreground">
        {{ emptyText }}
      </p>
      <DynamicScroller
        v-else
        ref="scrollerRef"
        :class="[THIN_SCROLLBAR_CLASS, 'ai-chat-list__scroller min-h-0']"
        :items="rows"
        :min-item-size="ITEM_MIN_SIZE"
        :buffer="SCROLL_BUFFER"
        :skip-hover="true"
        key-field="id"
      >
        <template #default="{ item, index, active }">
          <DynamicScrollerItem
            :item="item"
            :active="active"
            :data-index="index"
            :size-dependencies="rowSizeDependencies(item)"
            class="ai-chat-list__row"
          >
            <div
              v-if="item.type === 'chat'"
              class="w-full px-2 py-1.5 text-start"
            >
              <div
                class="cursor-pointer rounded-lg px-3 py-2.5"
                :class="item.chat.id === currentChatId ? 'bg-brand-primary/10' : 'bg-brand-primary/5'"
                @click="emit('select', item.chat)"
              >
                <div class="truncate text-sm">{{ chatTitle(item.chat) }}</div>
                <div class="mt-0.5 flex flex-wrap gap-1">
                  <template v-for="simpleId in item.chat.scope.simpleIds.slice(0, 3)" :key="simpleId">
                    <span v-if="documentLabel(simpleId)" class="line-clamp-2 py-0.5 text-xs text-muted-foreground">
                      {{ documentLabel(simpleId) }}
                    </span>
                  </template>
                </div>
                <div class="mt-0.5 flex items-center gap-2">
                  <div
                    class="min-w-0 flex-1 truncate text-xs text-muted-foreground"
                    :title="formatTime(item.chat.updatedAt).title"
                  >
                    {{ formatTime(item.chat.updatedAt).label }}<template v-if="replyCount(item.chat.id) > 0"> / {{ t('reader.aiReplyCount', '{count} replies', { count: replyCount(item.chat.id) }) }}</template>
                  </div>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    class="text-muted-foreground"
                    :title="t('reader.delete', 'Delete')"
                    @click.stop="askRemove(item.chat, $event)"
                  >
                    <Trash2 class="size-3.5" />
                  </Button>
                </div>
              </div>
            </div>
            <button
              v-else-if="item.type === 'header'"
              type="button"
              class="w-full truncate px-5 py-1.5 text-start text-xs text-muted-foreground"
              @click="emit('select', item.chat)"
            >
              {{ item.title }}
            </button>
            <div v-else class="w-full px-2 py-1.5 text-start">
              <button
                type="button"
                class="flex w-full flex-col rounded-lg bg-brand-primary/4 px-3 py-2.5 text-start"
                @click="selectHit(item)"
              >
                <span class="line-clamp-3 text-sm text-muted-foreground leading-[1.65]">
                  <template v-for="(part, partIndex) in snippetParts(item.hit.snippet)" :key="partIndex">
                    <mark v-if="part.match" class="text-foreground" style="background-color: rgba(255,212,0,0.45);padding-inline: 2px;border-radius: 3px;">{{ part.text }}</mark>
                    <template v-else>{{ part.text }}</template>
                  </template>
                </span>
              </button>
            </div>
          </DynamicScrollerItem>
        </template>
      </DynamicScroller>
    </div>
    <Teleport v-if="listRoot" :to="listRoot">
      <div
        v-if="pendingDelete"
        ref="deleteMenuEl"
        class="flex min-w-56 flex-col rounded-md border bg-popover p-2.5 text-popover-foreground shadow-md"
        role="dialog"
        :style="deleteMenuStyle"
        @pointerdown.stop
      >
        <AnnotationDeleteConfirm
          :busy="isDeleting"
          @cancel="cancelRemove"
          @confirm="confirmRemove"
        />
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.ai-chat-list__scroller {
  position: relative;
  width: 100%;
  min-height: 0;
  flex: 1 1 auto;
  overflow-y: auto;
}

.ai-chat-list__scroller :deep(.vue-recycle-scroller__item-wrapper) {
  box-sizing: border-box;
}

.ai-chat-list__scroller :deep(.vue-recycle-scroller__item-view) {
  box-sizing: border-box;
  width: 100%;
}

.ai-chat-list__row {
  display: block;
  width: 100%;
  box-sizing: border-box;
}
</style>
