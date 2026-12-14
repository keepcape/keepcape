<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import { ChevronLeft, ChevronRight, MoreHorizontal, Search, X } from '@lucide/vue'
import {
  loadAiReplyLanguage,
  orderChatMessages,
  type ChatPreprocessState,
  isImageCitation,
  type DocumentCitation,
  type LlmChat,
  type LlmMessage,
  type ResourceRef,
} from '@/ai/chat'
import { resolveShelfBookTitle, tabBookIds } from '@/ai/bookIdentity'
import { abortError, isSummaryAbortError } from '@/ai/summary/abort'
import {
  allowLongTextAnalysis,
  ensureBookSegmentSummaries,
  isLongTextAnalysisDeclined,
  longTextDeclinedCharCount,
  takeLongTextDeclineHint,
} from '@/ai/summary'
import { useChatService, type ChatServiceContextDeps } from '@/ai/chat/useChatService'
import { activateWorkspaceTabForResource, findOpenedReader, gotoDocumentCitation } from '@/ai/chat/gotoCitation'
import { useBookshelfStore } from '@/bookshelf/useBookshelfStore'
import { Button } from '@/components/ui/button'
import { useDismissOnOutside, useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { BOOK_TEXT_DIR_KEY } from '../textDirection'
import { useWorkspaceStore } from '@/stores'
import { beginAiQuotaNoticeCycle } from '@/user'
import AiChatList from './AiChatList.vue'
import AiCitationPopup from './AiCitationPopup.vue'
import AiComposer from './AiComposer.vue'
import AiMessageList from './AiMessageList.vue'
import AiMoreMenu from './AiMoreMenu.vue'
import AiPreprocessOverlay from './AiPreprocessOverlay.vue'
import AiLongTextConsent from './AiLongTextConsent.vue'
import { clearSearchHighlight } from './scrollToSearchHit'
import { useAiSheetSwipe, type AiSheetDrag } from './useAiSheetSwipe'

const props = withDefaults(
  defineProps<{
    chatDeps: ChatServiceContextDeps
    hideClose?: boolean
    showBack?: boolean
    scrollHeader?: boolean
    contentReady?: boolean
  }>(),
  {
    hideClose: false,
    showBack: false,
    scrollHeader: false,
    contentReady: true,
  },
)

const emit = defineEmits<{
  sheetDrag: [payload: AiSheetDrag]
}>()

const chatService = () => useChatService(props.chatDeps)

const { t } = useLocale()
const workspace = useWorkspaceStore()
const bookshelf = useBookshelfStore()
const { aiDraft, aiDraftRevision } = storeToRefs(workspace)
const inputText = ref('')
const pendingQuote = ref<DocumentCitation | undefined>()
const pendingImageContext = ref('')
const imageSeed = ref<string[]>([])
const imageSeedRevision = ref(0)
const chat = ref<LlmChat | undefined>()
const chatBooks = ref<ResourceRef[]>([])
const messages = ref<LlmMessage[]>([])
const inflightChatIds = ref(new Set<string>())
const preprocessByChat = ref<Record<string, ChatPreprocessState>>({})
const suppressedPreprocess = new Set<string>()
const consentByChat = ref<
  Record<string, { charCount: number; resolve: (accepted: boolean) => void; reject: (error: unknown) => void }>
>({})
const isLoading = ref(false)
const moreOpen = ref(false)
const isBodyScrolled = ref(false)
const moreMenuEl = ref<HTMLElement | null>(null)
const panelEl = ref<HTMLElement | null>(null)
const citationPopup = ref<{ citation: DocumentCitation; anchor: HTMLElement } | undefined>()
let followGeneration = 0
let citationJumpDepth = 0
let suppressHistoryReset = false
let savedScrollTop = 0
let isCreatingChat = false

const isViewGenerating = computed(() => {
  const id = chat.value?.id
  return !!id && inflightChatIds.value.has(id)
})

const analyzePreprocess = ref<ChatPreprocessState>({ phase: 'idle' })
const analysisDeclined = ref(false)
const isAnalyzingBook = ref(false)
let analyzeAbort: AbortController | undefined

const applyPreprocess = (chatId: string, state: ChatPreprocessState) => {
  if (state.phase === 'idle') {
    suppressedPreprocess.delete(chatId)
  } else if (suppressedPreprocess.has(chatId)) {
    return
  }
  preprocessByChat.value = { ...preprocessByChat.value, [chatId]: state }
}
const menuConsentOpen = ref(false)
const menuCharCount = ref(0)

const viewPreprocess = computed<ChatPreprocessState>(() => {
  if (analyzePreprocess.value.phase !== 'idle') {
    return analyzePreprocess.value
  }
  const id = chat.value?.id
  return (id && preprocessByChat.value[id]) || { phase: 'idle' }
})

const viewConsent = computed(() => {
  const id = chat.value?.id
  return id ? consentByChat.value[id] : undefined
})

const headerChatTitle = computed(() => {
  const title = chat.value?.title?.trim()
  if (!title || messages.value.length === 0) {
    return ''
  }
  return title
})

const focusedTab = computed(() => {
  const column = workspace.activeColumn
  return column?.activeTabId ? workspace.tabs[column.activeTabId] : undefined
})

const focusedResource = computed<ResourceRef | undefined>(() => {
  const tab = focusedTab.value
  const simpleId = tabBookIds(tab)[0] ?? ''
  if (!simpleId) {
    return undefined
  }
  return {
    simpleId,
    title: tab?.title || t('reader.currentDocument', 'This document'),
    cover: typeof tab?.cover === 'string' ? tab.cover : undefined,
  }
})

const focusedReader = computed(() => {
  const simpleId = focusedResource.value?.simpleId
  if (!simpleId) {
    return undefined
  }
  return findOpenedReader(simpleId)
})

const shelfTitleById = ref<Record<string, string>>({})
const shelfTitleRequests = new Map<string, Promise<string>>()

const loadShelfTitle = (simpleId: string) => {
  const id = simpleId.trim()
  if (!id) {
    return Promise.resolve('')
  }
  const pending = shelfTitleRequests.get(id)
  if (pending) {
    return pending
  }
  const request = resolveShelfBookTitle(id).then((title) => {
    const next = title ?? ''
    shelfTitleById.value = { ...shelfTitleById.value, [id]: next }
    return next
  })
  shelfTitleRequests.set(id, request)
  return request
}

const titledResource = (simpleId: string, cover?: string, fallbackTitle = ''): ResourceRef => ({
  simpleId,
  title: shelfTitleById.value[simpleId] || fallbackTitle,
  cover,
})

const candidates = computed<ResourceRef[]>(() => {
  const items: ResourceRef[] = []
  for (const tab of Object.values(workspace.tabs)) {
    const simpleId = tabBookIds(tab)[0] ?? ''
    if (!simpleId || items.some((item) => item.simpleId === simpleId)) {
      continue
    }
    items.push({
      simpleId,
      title: tab.title || simpleId,
      cover: typeof tab.cover === 'string' ? tab.cover : undefined,
    })
  }
  const focused = focusedResource.value
  if (focused && !items.some((item) => item.simpleId === focused.simpleId)) {
    items.unshift(focused)
  }
  return items
})

const panelResource = computed<ResourceRef | undefined>(() => {
  const bound = chatBooks.value[0]
  if (bound) {
    return bound
  }
  const scoped = chat.value?.scope?.simpleIds?.find(Boolean)
  const focused = focusedResource.value
  if (!scoped) {
    if (!focused) {
      return undefined
    }
    return titledResource(focused.simpleId, focused.cover, focused.title)
  }
  if (focused && focused.simpleId === scoped) {
    return titledResource(scoped, focused.cover, focused.title)
  }
  const openTitle = candidates.value.find((item) => item.simpleId === scoped)?.title
  return titledResource(scoped, undefined, openTitle)
})
const panelDir = inject(BOOK_TEXT_DIR_KEY, computed(() => 'ltr' as const))

const emptyDocument = computed(() => {
  const book = panelResource.value
  if (!book || !props.contentReady) {
    return undefined
  }
  const focusedCover =
    focusedResource.value?.simpleId === book.simpleId ? focusedTab.value?.cover : undefined
  return {
    title: book.title,
    cover: book.cover ?? focusedCover,
  }
})

useHistoryLayer(moreOpen, () => {
  moreOpen.value = false
})

useDismissOnOutside({
  isOpen: moreOpen,
  getRoots: () => [
    moreMenuEl.value,
    ...document.querySelectorAll<HTMLElement>('[data-reader-overlay]'),
  ],
  onDismiss: () => {
    moreOpen.value = false
  },
})

const toggleMore = () => {
  moreOpen.value = !moreOpen.value
}

const originFromEvent = (event: MouseEvent) => {
  const target = event.currentTarget
  if (target instanceof HTMLElement) {
    const rect = target.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  }
  return { x: event.clientX, y: event.clientY }
}

const closeMoreThen = async (open: () => void) => {
  moreOpen.value = false
  await nextTick()
  open()
}

const onOpenModelSettings = (event: MouseEvent) => {
  const origin = originFromEvent(event)
  void closeMoreThen(() => workspace.openAiModelSettings(origin))
}

const onOpenLanguageSettings = (event: MouseEvent) => {
  const origin = originFromEvent(event)
  void closeMoreThen(() => workspace.openAiLanguageSettings(origin))
}

const persistLast = async (next: LlmChat) => {
  const simpleIds = [...new Set((next.scope?.simpleIds ?? []).filter(Boolean))]
  if (simpleIds.length === 0) {
    return
  }
  const service = await chatService()
  await Promise.all(simpleIds.map((simpleId) => service.saveLastChatId(simpleId, next.id)))
}

const syncChatBooks = async (current: LlmChat | undefined) => {
  const ids = [...new Set((current?.scope?.simpleIds ?? []).filter(Boolean))]
  if (!current || ids.length === 0) {
    chatBooks.value = []
    return
  }
  const chatId = current.id
  const resolved = await Promise.all(
    ids.map(async (simpleId) => {
      const title = await loadShelfTitle(simpleId)
      const open = candidates.value.find((item) => item.simpleId === simpleId)
      return {
        simpleId,
        title: title || open?.title || '',
        cover: open?.cover,
      }
    }),
  )
  if (chat.value?.id === chatId) {
    chatBooks.value = resolved
  }
}

const boundSimpleId = () =>
  chatBooks.value[0]?.simpleId ||
  chat.value?.scope?.simpleIds?.find(Boolean) ||
  focusedResource.value?.simpleId

const refreshAnalysisDeclined = async () => {
  const simpleId = boundSimpleId()
  analysisDeclined.value = simpleId ? await isLongTextAnalysisDeclined(simpleId) : false
}

const notifyInfo = (message: string) => {
  const notifier =
    ReaderHub.getFocusReader()?.notifier ??
    ReaderHub.getActiveReader()?.notifier ??
    ReaderHub.readers[0]?.notifier
  notifier?.info(message)
}

const openAnalyzeConsent = async () => {
  const simpleId = boundSimpleId()
  if (!simpleId || isAnalyzingBook.value || isViewGenerating.value || viewConsent.value) {
    return
  }
  moreOpen.value = false
  menuCharCount.value = await longTextDeclinedCharCount(simpleId)
  menuConsentOpen.value = true
}

const runAnalyzeCurrentBook = async () => {
  const simpleId = boundSimpleId()
  if (!simpleId || isAnalyzingBook.value) {
    return
  }
  isAnalyzingBook.value = true
  const abort = new AbortController()
  analyzeAbort = abort
  try {
    await allowLongTextAnalysis(simpleId)
    const { apiClient, account, aiQuota, storage, crypto, events, locale, httpClient } = props.chatDeps
    await ensureBookSegmentSummaries({
      simpleId,
      summaryDeps: { apiClient, account, aiQuota, storage, crypto, events, locale, httpClient },
      askLongTextConsent: async () => true,
      signal: abort.signal,
      onExtractProgress: (progress) => {
        if (abort.signal.aborted) {
          return
        }
        analyzePreprocess.value = {
          phase: 'extract',
          total: progress.total,
          index: progress.index,
          text: progress.text,
        }
      },
      onSummarizeProgress: (progress) => {
        if (abort.signal.aborted) {
          return
        }
        analyzePreprocess.value = { phase: 'summarize', progress }
      },
    })
  } catch (error) {
    if (!isSummaryAbortError(error)) {
      throw error
    }
  } finally {
    if (analyzeAbort === abort) {
      analyzeAbort = undefined
    }
    analyzePreprocess.value = { phase: 'idle' }
    isAnalyzingBook.value = false
    await refreshAnalysisDeclined()
  }
}

const settleMenuConsent = (accepted: boolean) => {
  menuConsentOpen.value = false
  if (accepted) {
    void runAnalyzeCurrentBook()
  }
}

const chatMatchesResource = (current: LlmChat | undefined, simpleId?: string) => {
  if (!current || !simpleId) {
    return false
  }
  return (current.scope?.simpleIds ?? []).includes(simpleId)
}

const openBookById = async (simpleId: string) => {
  if (activateWorkspaceTabForResource(workspace, simpleId)) {
    return true
  }
  return bookshelf.openResource({ simpleId }, { quiet: true })
}

const waitForReader = async (simpleId: string) => {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (findOpenedReader(simpleId)) {
      return true
    }
    await new Promise((resolve) => {
      window.setTimeout(resolve, 150)
    })
  }
  return false
}

const clearQuoteIfNotFor = (simpleId?: string) => {
  const quote = pendingQuote.value
  if (!quote) {
    return
  }
  if (!simpleId || quote.simpleId !== simpleId) {
    pendingQuote.value = undefined
  }
}

const markInflight = (chatId: string) => {
  const next = new Set(inflightChatIds.value)
  next.add(chatId)
  inflightChatIds.value = next
}

const clearInflight = (chatId: string) => {
  const next = new Set(inflightChatIds.value)
  next.delete(chatId)
  inflightChatIds.value = next
  const { [chatId]: _preprocess, ...restPreprocess } = preprocessByChat.value
  preprocessByChat.value = restPreprocess
  const { [chatId]: leftoverConsent, ...restConsent } = consentByChat.value
  consentByChat.value = restConsent
  leftoverConsent?.resolve(false)
}

const isCurrentChat = (message: LlmMessage) => message.chatId === chat.value?.id

const ensureChat = async (titleHint?: string) => {
  if (chat.value) {
    return chat.value
  }
  const simpleId = focusedResource.value?.simpleId
  if (!simpleId) {
    throw new Error('No document to chat with')
  }
  const service = await chatService()
  const created = await service.createChat({
    scope: { simpleIds: [simpleId] },
    title: titleHint?.trim() || inputText.value,
  })
  chat.value = created
  await persistLast(created)
  return created
}

let loadChatSeq = 0

const loadChat = async (chatId: string, generation = followGeneration) => {
  const loadSeq = ++loadChatSeq
  isLoading.value = true
  try {
    const service = await chatService()
    const loaded = await service.getChat(chatId)
    if (generation !== followGeneration) {
      return
    }
    const nextMessages = loaded ? await service.loadMessages(loaded.id) : []
    if (generation !== followGeneration) {
      return
    }
    chat.value = loaded
    messages.value = nextMessages
    if (loaded) {
      await persistLast(loaded)
      await syncChatBooks(loaded)
    } else {
      chatBooks.value = []
    }
  } finally {
    if (loadSeq === loadChatSeq) {
      isLoading.value = false
    }
  }
}

const followFocusedResource = async () => {
  if (citationJumpDepth > 0 || (props.showBack && !workspace.showAi)) {
    return
  }
  let generation = ++followGeneration
  const simpleId = focusedResource.value?.simpleId
  closeCitationPopup()
  clearQuoteIfNotFor(simpleId)
  if (!simpleId) {
    dismissSearchNav()
    chat.value = undefined
    chatBooks.value = []
    messages.value = []
    return
  }
  if (chatMatchesResource(chat.value, simpleId)) {
    await syncChatBooks(chat.value)
    return
  }
  dismissSearchNav()
  generation = followGeneration
  const service = await chatService()
  const lastId = await service.getLastChatId(simpleId)
  if (generation !== followGeneration) {
    return
  }
  if (lastId) {
    await loadChat(lastId, generation)
    return
  }
  chat.value = undefined
  chatBooks.value = []
  messages.value = []
}

const resolveResponseLanguage = async () => {
  try {
    const { httpClient, storage, locale } = props.chatDeps
    const replyLanguage = await loadAiReplyLanguage({ httpClient, storage, locale })
    return replyLanguage.code
  } catch {
    return ''
  }
}

const applyMessageCallbacks = {
  onUser: (message: LlmMessage) => {
    if (!isCurrentChat(message)) {
      return
    }
    messages.value = orderChatMessages([...messages.value.filter((item) => item.id !== message.id), message])
  },
  onAssistant: (message: LlmMessage) => {
    if (!isCurrentChat(message)) {
      return
    }
    const existing = messages.value.find((item) => item.id === message.id)
    const next = existing ? { ...existing, ...message } : message
    messages.value = orderChatMessages([...messages.value.filter((item) => item.id !== message.id), next])
  },
  onChat: (next: LlmChat) => {
    if (chat.value?.id !== next.id) {
      return
    }
    chat.value = next
  },
}

const resolveSearchSimpleIds = () => {
  const scoped = chat.value?.scope?.simpleIds?.filter(Boolean) ?? []
  if (scoped.length > 0) {
    return [...new Set(scoped)]
  }
  return focusedResource.value?.simpleId ? [focusedResource.value.simpleId] : []
}

const documentsForIds = (ids: string[]) => {
  const byId = new Map<string, ResourceRef>()
  for (const item of [...chatBooks.value, ...candidates.value]) {
    byId.set(item.simpleId, item)
  }
  const book = panelResource.value
  return ids.map(
    (simpleId) =>
      byId.get(simpleId) ?? {
        simpleId,
        title: book?.simpleId === simpleId ? book.title : simpleId,
        cover: book?.simpleId === simpleId ? book.cover : undefined,
      },
  )
}

const askLongTextConsent = (chatId: string) => (charCount: number) =>
  new Promise<boolean>((resolve, reject) => {
    consentByChat.value = {
      ...consentByChat.value,
      [chatId]: { charCount, resolve, reject },
    }
  })

const settleLongText = (accepted: boolean) => {
  const id = chat.value?.id
  if (!id) {
    return
  }
  const pending = consentByChat.value[id]
  if (!pending) {
    return
  }
  const { [id]: _removed, ...rest } = consentByChat.value
  consentByChat.value = rest
  pending.resolve(accepted)
  if (!accepted) {
    analysisDeclined.value = true
    const simpleId = boundSimpleId()
    if (simpleId) {
      void takeLongTextDeclineHint(simpleId).then((show) => {
        if (show) {
          notifyInfo(t('reader.analyzeBookInMenu', 'You can analyze this book from the More menu at the top right.'))
        }
      })
    }
  }
}

useHistoryLayer(
  () => !!viewConsent.value || menuConsentOpen.value,
  () => {
    if (menuConsentOpen.value) {
      settleMenuConsent(false)
      return
    }
    settleLongText(false)
  },
)

const sendMessage = async (
  text: string,
  images: string[] = [],
  quote?: DocumentCitation,
  displayInput?: string,
  imageContext?: string,
  deeperKind?: 'explain' | 'lookup',
) => {
  if ((!text && images.length === 0) || isViewGenerating.value || !boundSimpleId()) {
    return
  }
  const { handleMemberFeature } = await import('@/membership/featureAccess')
  if (!(await handleMemberFeature('ai'))) {
    return
  }
  beginAiQuotaNoticeCycle()
  const current = await ensureChat(displayInput)
  markInflight(current.id)
  try {
    const service = await chatService()
    const simpleIds = resolveSearchSimpleIds()
    const responseLanguage = await resolveResponseLanguage()
    await service.send(
      {
        chatId: current.id,
        text,
        images,
        quote,
        displayInput,
        imageContext,
        deeperKind,
        simpleIds: simpleIds,
        documents: documentsForIds(simpleIds),
        responseLanguage: responseLanguage || undefined,
      },
      {
        ...applyMessageCallbacks,
        onPreprocess: (state) => {
          applyPreprocess(current.id, state)
        },
        askLongTextConsent: askLongTextConsent(current.id),
      },
    )
  } finally {
    clearInflight(current.id)
    await refreshAnalysisDeclined()
  }
}

const applyDraft = () => {
  const draft = aiDraft.value
  if (!draft) {
    return
  }
  aiDraft.value = null
  const citation = draft.citation
  if (draft.images?.length) {
    pendingQuote.value = citation
    imageSeed.value = draft.images
    pendingImageContext.value = draft.imageContext?.trim() ?? ''
    imageSeedRevision.value += 1
    if (citation?.simpleId && citation.simpleId !== focusedResource.value?.simpleId) {
      activateWorkspaceTabForResource(workspace, citation.simpleId)
    }
  } else if (citation) {
    pendingQuote.value = citation
    imageSeed.value = []
    pendingImageContext.value = ''
    imageSeedRevision.value += 1
    if (citation.simpleId && citation.simpleId !== focusedResource.value?.simpleId) {
      activateWorkspaceTabForResource(workspace, citation.simpleId)
    }
  }
  if (draft.autoSend && draft.text?.trim()) {
    const quote = citation ?? pendingQuote.value
    pendingQuote.value = undefined
    void sendMessage(draft.text.trim(), [], quote, draft.displayInput, undefined, draft.deeperKind)
  }
}

const onBookImageCleared = () => {
  pendingImageContext.value = ''
  if (isImageCitation(pendingQuote.value)) {
    pendingQuote.value = undefined
  }
}

const submit = async (images: string[] = []) => {
  const text = inputText.value.trim()
  if ((!text && images.length === 0) || isViewGenerating.value || !boundSimpleId()) {
    return
  }
  const quote = pendingQuote.value
  const imageContext = pendingImageContext.value.trim() || undefined
  inputText.value = ''
  pendingQuote.value = undefined
  pendingImageContext.value = ''
  await sendMessage(text, images, quote, undefined, imageContext)
}

const askRelated = async (question: string) => {
  const text = question.trim()
  if (!text || isViewGenerating.value) {
    return
  }
  await sendMessage(text)
}

const deleteMessage = async (message: LlmMessage) => {
  if (!chat.value || isViewGenerating.value) {
    return
  }
  const service = await chatService()
  await service.deleteMessage(chat.value.id, message.id)
  const removed = new Set([message.id])
  if (message.role === 'user') {
    for (const item of messages.value) {
      if (item.role === 'assistant' && item.inputMessageId === message.id && item.state !== 'done') {
        removed.add(item.id)
      }
    }
  }
  messages.value = messages.value.filter((item) => !removed.has(item.id))
}

const regenerate = async (message: LlmMessage) => {
  if (!chat.value || isViewGenerating.value) {
    return
  }
  const { handleMemberFeature } = await import('@/membership/featureAccess')
  if (!(await handleMemberFeature('ai'))) {
    return
  }
  beginAiQuotaNoticeCycle()
  const chatId = chat.value.id
  markInflight(chatId)
  try {
    const service = await chatService()
    const responseLanguage = await resolveResponseLanguage()
    await service.regenerate(
      {
        chatId,
        messageId: message.id,
        simpleIds: resolveSearchSimpleIds(),
        documents: documentsForIds(resolveSearchSimpleIds()),
        responseLanguage: responseLanguage || undefined,
      },
      {
        ...applyMessageCallbacks,
        onPreprocess: (state) => {
          applyPreprocess(chatId, state)
        },
        askLongTextConsent: askLongTextConsent(chatId),
      },
    )
  } finally {
    clearInflight(chatId)
    await refreshAnalysisDeclined()
  }
}

const stop = async () => {
  if (analyzeAbort && !analyzeAbort.signal.aborted) {
    analyzeAbort.abort()
    analyzePreprocess.value = { phase: 'idle' }
  }
  const chatId = chat.value?.id
  if (!chatId) {
    return
  }
  const preprocess = preprocessByChat.value[chatId]
  if (preprocess && preprocess.phase !== 'idle') {
    suppressedPreprocess.add(chatId)
    preprocessByChat.value = { ...preprocessByChat.value, [chatId]: { phase: 'idle' } }
  }
  const pending = consentByChat.value[chatId]
  if (pending) {
    const { [chatId]: _removed, ...rest } = consentByChat.value
    consentByChat.value = rest
    pending.reject(abortError())
  }
  const service = await chatService()
  await service.cancelChat(chatId)
}

const createNew = async () => {
  const simpleId = focusedResource.value?.simpleId
  if (!simpleId || isCreatingChat) {
    return
  }
  isCreatingChat = true
  try {
    dismissSearchNav()
    if (messages.value.length === 0 && chatMatchesResource(chat.value, simpleId)) {
      clearQuoteIfNotFor(simpleId)
      moreOpen.value = false
      closeCitationPopup()
      return
    }
    clearQuoteIfNotFor(simpleId)
    const service = await chatService()
    const created = await service.createChat({
      scope: {
        simpleIds: [simpleId],
      },
    })
    chat.value = created
    messages.value = []
    await syncChatBooks(created)
    moreOpen.value = false
    closeCitationPopup()
    await persistLast(created)
  } finally {
    isCreatingChat = false
  }
}

const messageListRef = ref<{
  holdFollow: () => void
  releaseFollow: () => void
  scrollToStart: () => Promise<void>
  scrollToHit: (messageId: string, keyword: string, occurrence: number) => Promise<boolean>
  readScrollTop: () => number
  writeScrollTop: (top: number) => void
} | null>(null)

const rememberChatScroll = () => {
  savedScrollTop = messageListRef.value?.readScrollTop() ?? savedScrollTop
}

const restoreChatScroll = async () => {
  await nextTick()
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve())
    })
  })
  messageListRef.value?.writeScrollTop(savedScrollTop)
}
const historyAlive = ref(false)
const historyOpen = ref(false)

type AiSearchNavHit = {
  chat: LlmChat
  messageId: string
  occurrence: number
}

type AiSearchNav = {
  keyword: string
  index: number
  hits: AiSearchNavHit[]
}

const searchNav = ref<AiSearchNav | null>(null)
const historyListRef = ref<{ resetSearch: () => void } | null>(null)
const searchNavOpen = computed(() => searchNav.value !== null)
const searchNavLabel = computed(() => {
  const nav = searchNav.value
  if (!nav || nav.hits.length === 0) {
    return ''
  }
  return `${nav.index + 1}/${nav.hits.length}`
})
let searchNavSeq = 0
let dismissSearchNavProgrammatically = false

const dismissSearchNav = () => {
  dismissSearchNavProgrammatically = true
  try {
    searchNavSeq += 1
    followGeneration += 1
    searchNav.value = null
    clearSearchHighlight()
    messageListRef.value?.releaseFollow()
  } finally {
    dismissSearchNavProgrammatically = false
  }
}

const closeSearchEverywhere = () => {
  if (suppressHistoryReset) {
    return
  }
  if (!dismissSearchNavProgrammatically) {
    historyListRef.value?.resetSearch()
  }
  if (searchNav.value) {
    dismissSearchNav()
  }
}

const closeHistory = () => {
  if (suppressHistoryReset) {
    return
  }
  historyOpen.value = false
}

const openHistory = () => {
  moreOpen.value = false
  closeCitationPopup()
  historyAlive.value = true
  historyOpen.value = true
}

const toggleHistory = () => {
  if (historyOpen.value) {
    moreOpen.value = false
    closeHistory()
    return
  }
  openHistory()
}

const sheetSwipeEnabled = computed(() => props.showBack)
const sheetSwipeBlocked = computed(
  () => moreOpen.value || !!citationPopup.value || !!viewConsent.value || menuConsentOpen.value,
)
const {
  historyLayerVisible,
  historyStyle,
  onPointerDown: onSheetPointerDown,
  onClickCapture: onSheetClickCapture,
  resetGesture,
} = useAiSheetSwipe({
  panelRef: panelEl,
  enabled: sheetSwipeEnabled,
  isBlocked: sheetSwipeBlocked,
  isHistoryOpen: historyOpen,
  onOpenHistory: () => {
    openHistory()
  },
  onCloseHistory: () => {
    closeHistory()
  },
  onDismissSheet: () => {
    workspace.closeAi()
  },
  onSheetOffset: (offset, animating) => {
    emit('sheetDrag', { offset, animating })
  },
})

watch(historyLayerVisible, (visible) => {
  if (visible) {
    historyAlive.value = true
  }
})

const historyLayer = useHistoryLayer(historyOpen, closeHistory)
const searchLayer = useHistoryLayer(searchNavOpen, closeSearchEverywhere)

onBeforeUnmount(() => {
  clearSearchHighlight()
})

const keepQuoteForChat = (item: LlmChat) => {
  const quote = pendingQuote.value
  if (!quote?.simpleId) {
    return
  }
  const kept = item.scope.simpleIds.some((id) => id === quote.simpleId)
  if (!kept) {
    pendingQuote.value = undefined
  }
}

const revealHistoryTarget = async (
  target: { type: 'start' } | { type: 'hit'; messageId: string; keyword: string; occurrence: number },
) => {
  await nextTick()
  if (target.type === 'start') {
    await messageListRef.value?.scrollToStart()
    return
  }
  const jump = () =>
    messageListRef.value?.scrollToHit(target.messageId, target.keyword, target.occurrence)
  const jumped = await jump()
  if (jumped) {
    return
  }
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve())
  })
  await jump()
}

const onSelectChat = async (item: LlmChat) => {
  dismissSearchNav()
  moreOpen.value = false
  closeHistory()
  closeCitationPopup()
  keepQuoteForChat(item)
  messageListRef.value?.holdFollow()
  try {
    await loadChat(item.id)
    await revealHistoryTarget({ type: 'start' })
  } finally {
    messageListRef.value?.releaseFollow()
  }
}

const onSelectHit = async (payload: {
  chat: LlmChat
  messageId: string
  occurrence: number
  keyword: string
  index: number
  hits: AiSearchNavHit[]
}) => {
  moreOpen.value = false
  closeHistory()
  closeCitationPopup()
  if (payload.index < 0 || payload.hits.length === 0 || !payload.keyword.trim()) {
    dismissSearchNav()
    return
  }
  const seq = ++searchNavSeq
  const generation = ++followGeneration
  searchNav.value = {
    keyword: payload.keyword,
    index: payload.index,
    hits: payload.hits,
  }
  keepQuoteForChat(payload.chat)
  messageListRef.value?.holdFollow()
  try {
    if (chat.value?.id !== payload.chat.id) {
      await loadChat(payload.chat.id, generation)
    }
    if (seq !== searchNavSeq || generation !== followGeneration || !searchNav.value) {
      return
    }
    if (chat.value?.id !== payload.chat.id) {
      dismissSearchNav()
      return
    }
    await revealHistoryTarget({
      type: 'hit',
      messageId: payload.messageId,
      keyword: payload.keyword,
      occurrence: payload.occurrence,
    })
  } finally {
    if (seq === searchNavSeq) {
      messageListRef.value?.releaseFollow()
    }
  }
}

const stepSearchNav = (delta: number) => {
  const nav = searchNav.value
  if (!nav) {
    return
  }
  const index = nav.index + delta
  const hit = nav.hits[index]
  if (!hit) {
    return
  }
  void onSelectHit({
    chat: hit.chat,
    messageId: hit.messageId,
    occurrence: hit.occurrence,
    keyword: nav.keyword,
    index,
    hits: nav.hits,
  })
}

const onDeletedChat = (chatId: string) => {
  void chatService().then((service) => service.cancelChat(chatId))
  clearInflight(chatId)
  if (chat.value?.id === chatId) {
    chat.value = undefined
    chatBooks.value = []
    messages.value = []
  }
  const nav = searchNav.value
  if (!nav) {
    return
  }
  const current = nav.hits[nav.index]
  const hits = nav.hits.filter((item) => item.chat.id !== chatId)
  if (!current || current.chat.id === chatId || hits.length === 0) {
    dismissSearchNav()
    return
  }
  let index = nav.index
  for (let i = 0; i < nav.index; i += 1) {
    if (nav.hits[i]?.chat.id === chatId) {
      index -= 1
    }
  }
  searchNav.value = {
    ...nav,
    hits,
    index: Math.max(0, Math.min(index, hits.length - 1)),
  }
}

const closeCitationPopup = () => {
  citationPopup.value = undefined
}

const resumeCitationSession = () => {
  workspace.clearAiCitationReturn()
  if (historyOpen.value) {
    historyLayer.reopen()
  }
  if (searchNavOpen.value) {
    searchLayer.reopen()
  }
  void restoreChatScroll()
}

const jumpToCitation = async (citation: DocumentCitation) => {
  citationJumpDepth += 1
  try {
    if (props.showBack) {
      followGeneration += 1
      rememberChatScroll()
      closeCitationPopup()
      suppressHistoryReset = true
      try {
        workspace.beginAiCitationReturn()
      } finally {
        suppressHistoryReset = false
      }
    } else {
      closeCitationPopup()
    }
    let result = await gotoDocumentCitation(citation, workspace)
    if ((result === 'other-document' || result === 'no-reader') && citation.simpleId) {
      const opened = await openBookById(citation.simpleId)
      if (opened && (await waitForReader(citation.simpleId))) {
        result = await gotoDocumentCitation(citation, workspace)
      }
    }
    if (result === 'other-document' || result === 'no-reader') {
      const notifier =
        ReaderHub.getFocusReader()?.notifier ??
        ReaderHub.getActiveReader()?.notifier ??
        ReaderHub.readers[0]?.notifier
      notifier?.info(
        t('reader.openDocumentToJump', 'Open “{title}” first to jump to this location', {
          title: citation.resourceTitle || citation.simpleId,
        }),
      )
    }
    await nextTick()
  } finally {
    citationJumpDepth -= 1
  }
}

const onCite = async (citation: DocumentCitation, anchor?: HTMLElement) => {
  if (!anchor) {
    await jumpToCitation(citation)
    return
  }
  const current = citationPopup.value
  if (current?.citation.id === citation.id && current.anchor === anchor) {
    closeCitationPopup()
    return
  }
  citationPopup.value = { citation, anchor }
}

watch(aiDraftRevision, () => {
  if (!props.contentReady) {
    return
  }
  applyDraft()
})

const syncFocusedChat = async () => {
  if (!props.contentReady) {
    return
  }
  const shouldSendDraft = !!aiDraft.value?.autoSend
  if (!shouldSendDraft) {
    applyDraft()
  }
  await followFocusedResource()
  if (shouldSendDraft) {
    applyDraft()
  }
}

watch(
  () => boundSimpleId(),
  () => {
    void refreshAnalysisDeclined()
  },
  { immediate: true },
)

watch(
  () => focusedResource.value?.simpleId,
  (simpleId) => {
    if (simpleId) {
      void loadShelfTitle(simpleId)
    }
    if (!props.contentReady || citationJumpDepth > 0 || (props.showBack && !workspace.showAi)) {
      return
    }
    void followFocusedResource()
  },
)

watch(
  () => workspace.showAi,
  (open) => {
    if (!props.showBack) {
      return
    }
    resetGesture()
    if (!open) {
      rememberChatScroll()
      return
    }
    if (workspace.aiCitationReturn) {
      resumeCitationSession()
      return
    }
    void followFocusedResource()
  },
)

watch(
  () => props.contentReady,
  (ready) => {
    if (!ready) {
      isBodyScrolled.value = false
      return
    }
    void syncFocusedChat()
  },
)

onMounted(() => {
  void syncFocusedChat()
})
</script>

<template>
  <aside
    ref="panelEl"
    class="relative flex h-full min-h-0 flex-col bg-card"
    :class="showBack ? 'ai-sheet-swipe overflow-hidden' : ''"
    :dir="panelDir"
    data-ai-panel
    data-ai-type
    @pointerdown="onSheetPointerDown"
    @click.capture="onSheetClickCapture"
  >
    <header
      v-if="historyOpen && !showBack"
      class="relative z-40 flex h-11 shrink-0 items-center gap-0.5 border-b px-1"
    >
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        :title="t('reader.back', 'Back')"
        :aria-label="t('reader.back', 'Back')"
        @click="closeHistory"
      >
        <ChevronLeft class="size-4 rtl:-scale-x-100" />
      </Button>
      <div class="absolute inset-x-16 truncate px-2 text-center text-sm">
        {{ t('reader.aiChatHistory', 'Chat history') }}
      </div>
    </header>
    <header
      v-else
      class="relative z-40 flex h-11 shrink-0 items-center gap-0.5 px-1"
      :class="showBack || scrollHeader ? (isBodyScrolled ? 'shadow-[0_6px_8px_-6px_rgba(0,0,0,0.1)]' : '') : 'border-b'"
    >
      <Button
        v-if="showBack"
        type="button"
        size="icon-sm"
        variant="ghost"
        :title="t('reader.back', 'Back')"
        :aria-label="t('reader.back', 'Back')"
        @click="historyOpen ? closeHistory() : workspace.closeAi()"
      >
        <ChevronLeft class="size-4 rtl:-scale-x-100" />
      </Button>
      <div
        v-if="panelResource && (headerChatTitle || panelResource.title)"
        class="absolute inset-x-16 flex min-w-0 flex-col items-center justify-center px-2 py-0.5"
      >
        <template v-if="headerChatTitle">
          <span class="w-full truncate text-center text-sm">{{ headerChatTitle }}</span>
          <span
            v-if="panelResource.title"
            class="w-full truncate text-center text-xs leading-tight text-muted-foreground"
          >
            {{ panelResource.title }}
          </span>
        </template>
        <span
          v-else
          class="w-full truncate text-center text-sm"
        >
          {{ panelResource.title }}
        </span>
      </div>
      <div
        v-else-if="!panelResource"
        class="absolute inset-x-16 truncate px-2 text-center text-sm text-muted-foreground"
      >
        {{ t('reader.openBookToChat', 'Open a book to ask questions') }}
      </div>
      <div class="ms-auto flex items-center gap-0.5">
        <div
          ref="moreMenuEl"
          class="relative"
        >
          <Button
            type="button"
            size="icon-sm"
            :variant="moreOpen ? 'secondary' : 'ghost'"
            :title="t('reader.more', 'More')"
            @click="toggleMore"
          >
            <MoreHorizontal class="size-4" />
          </Button>
          <Transition name="pop-scale">
          <div
            v-if="moreOpen"
            class="pop-scale pop-origin-top-end absolute end-0 top-full z-40 mt-1"
          >
            <AiMoreMenu
              :chat-deps="chatDeps"
              :show-analyze-book="analysisDeclined"
              :history-open="historyOpen"
              @new-chat="createNew"
              @open-history="toggleHistory"
              @analyze-book="openAnalyzeConsent"
              @open-model="onOpenModelSettings"
              @open-language="onOpenLanguageSettings"
            />
          </div>
          </Transition>
        </div>
        <Button
          v-if="!hideClose"
          type="button"
          size="icon-sm"
          variant="ghost"
          :title="t('reader.close', 'Close')"
          @click="workspace.closeAi()"
        >
          <X class="size-4" />
        </Button>
      </div>
    </header>

    <div v-show="showBack || !historyOpen" class="relative flex min-h-0 flex-1 flex-col">
      <AiMessageList
        v-if="contentReady"
        ref="messageListRef"
        :messages="messages"
        :loading="isLoading"
        :generating="isViewGenerating"
        :empty-document="emptyDocument"
        :empty-hint="
          panelResource
            ? undefined
            : t('reader.openBookToChat', 'Open a book to ask questions')
        "
        @cite="onCite"
        @scrolled="isBodyScrolled = $event"
        @retry="regenerate"
        @regenerate="regenerate"
        @delete="deleteMessage"
        @ask="askRelated"
      />
      <div
        v-else
        class="min-h-0 flex-1"
      />
      <div
        v-if="searchNav"
        class="pointer-events-none absolute inset-x-0 bottom-2 z-20 flex justify-center px-3"
      >
        <div class="pointer-events-auto flex items-center gap-0.5 rounded-full border bg-popover/95 px-2.5 py-1 text-popover-foreground shadow-[0_-8px_24px_rgba(0,0,0,0.12)] backdrop-blur-sm">
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            :title="t('reader.search', 'Search')"
            :aria-label="t('reader.search', 'Search')"
            @click="openHistory"
          >
            <Search class="size-4" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            :title="t('reader.searchPrevious', 'Previous result')"
            :aria-label="t('reader.searchPrevious', 'Previous result')"
            :disabled="searchNav.index <= 0"
            @click="stepSearchNav(-1)"
          >
            <ChevronLeft class="size-4 rtl:-scale-x-100" />
          </Button>
          <span class="min-w-12 px-1 text-center text-xs tabular-nums text-muted-foreground">{{ searchNavLabel }}</span>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            :title="t('reader.searchNext', 'Next result')"
            :aria-label="t('reader.searchNext', 'Next result')"
            :disabled="searchNav.index >= searchNav.hits.length - 1"
            @click="stepSearchNav(1)"
          >
            <ChevronRight class="size-4 rtl:-scale-x-100" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            :title="t('reader.searchClose', 'Close')"
            :aria-label="t('reader.searchClose', 'Close')"
            @click="closeSearchEverywhere"
          >
            <X class="size-4" />
          </Button>
        </div>
      </div>
    </div>
    <AiComposer
      v-show="showBack || !historyOpen"
      v-model="inputText"
      :generating="isViewGenerating"
      :disabled="!panelResource"
      :quote="pendingQuote"
      :seed-images="imageSeed"
      :seed-revision="imageSeedRevision"
      @submit="submit"
      @stop="stop"
      @clear-quote="pendingQuote = undefined"
      @goto-quote="onCite"
      @book-image-cleared="onBookImageCleared"
    />
    <AiChatList
      v-if="historyAlive && !showBack"
      ref="historyListRef"
      v-show="historyOpen"
      class="min-h-0 flex-1"
      :chat-deps="chatDeps"
      :simple-id="panelResource?.simpleId || focusedResource?.simpleId"
      :current-chat-id="chat?.id"
      :visible="historyOpen"
      @select="onSelectChat"
      @select-hit="onSelectHit"
      @deleted="onDeletedChat"
      @search-dismiss="dismissSearchNav"
    />
    <div
      v-if="showBack && historyAlive"
      v-show="historyLayerVisible"
      class="absolute inset-0 z-40 flex min-h-0 flex-col bg-card will-change-transform"
      :style="historyStyle"
      data-ai-chat-history-layer
    >
      <header class="relative flex h-11 shrink-0 items-center gap-0.5 border-b px-1">
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          :title="t('reader.back', 'Back')"
          :aria-label="t('reader.back', 'Back')"
          @click="closeHistory"
        >
          <ChevronLeft class="size-4 rtl:-scale-x-100" />
        </Button>
        <div class="absolute inset-x-16 truncate px-2 text-center text-sm">
          {{ t('reader.aiChatHistory', 'Chat history') }}
        </div>
      </header>
      <AiChatList
        v-if="historyAlive"
        ref="historyListRef"
        class="min-h-0 flex-1"
        :chat-deps="chatDeps"
        :simple-id="panelResource?.simpleId || focusedResource?.simpleId"
        :current-chat-id="chat?.id"
        :visible="historyOpen"
        @select="onSelectChat"
        @select-hit="onSelectHit"
        @deleted="onDeletedChat"
        @search-dismiss="dismissSearchNav"
      />
    </div>
    <AiPreprocessOverlay
      :state="viewPreprocess"
      @cancel="stop"
    />
    <AiLongTextConsent
      :open="!!viewConsent || menuConsentOpen"
      :char-count="viewConsent?.charCount ?? menuCharCount"
      @yes="viewConsent ? settleLongText(true) : settleMenuConsent(true)"
      @no="viewConsent ? settleLongText(false) : settleMenuConsent(false)"
    />
    <AiCitationPopup
      :open="!!citationPopup"
      :citation="citationPopup?.citation"
      :anchor="citationPopup?.anchor"
      :owner="panelEl"
      @close="closeCitationPopup"
      @goto="jumpToCitation"
    />
  </aside>
</template>

<style scoped>
.ai-sheet-swipe,
.ai-sheet-swipe :deep(*:not(input):not(textarea):not(select)) {
  touch-action: pan-y;
  overscroll-behavior-x: none;
}
</style>
