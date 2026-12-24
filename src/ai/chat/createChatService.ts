import type { ChatCompletionContentPart, ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { DeeperKind, LlmToolCall } from '../llm/contentParts'
import { isBlockedFinishReason } from '../llm/contentFilter'
import type { ILlmClient } from '../llm'
import type { ILlmChatStorage, PagingLlmChats, StoredLlmChat, StoredLlmMessage } from '@/storage/ILlmChatStorage'
import type { DataSearchOptions } from '@/storage/IStorage'
import { lastAssistantMessage, orderChatMessages } from '@/storage/models/llmChat'
import { isSummaryAbortError, SUMMARY_CANCELLED_MESSAGE, throwIfAborted } from '../summary/abort'
import { buildChatSystemPrompt, type UnanalyzedBookPrompt } from './buildChatSystemPrompt'
import { dropConsecutiveUserMessages, messagesToChatHistory } from './chatHistory'
import { resolveMessageCitations, stripUnmatchedCitationRefs } from './citations'
import { fetchRelatedQuestions } from './relatedQuestions'
import type {
  ChatScope,
  DocumentCitation,
  LlmChat,
  LlmMessage,
  ResourceRef,
} from './types'

const readDeeperKind = (message: LlmMessage): DeeperKind | undefined => {
  const part = message.contents?.find((item) => item.type === 'user')
  if (part?.type !== 'user') {
    return undefined
  }
  return part.deeperKind === 'explain' || part.deeperKind === 'lookup' ? part.deeperKind : undefined
}

const HISTORY_COUNT = 16
const TITLE_MAX_CHARS = 40
const UI_FLUSH_MS = 100

export type ChatPreprocessState =
  | { phase: 'idle' }
  | { phase: 'extract'; simpleId?: string; total?: number; index?: number; text?: string }
  | { phase: 'summarize'; progress?: number }
  | { phase: 'ask' }

export type PreparedBookTools = {
  resources: ResourceRef[]
  unanalyzedBooks?: UnanalyzedBookPrompt[]
  tools?: ChatCompletionTool[]
  executeToolCall?: (call: LlmToolCall) => Promise<string>
  getCitations: () => DocumentCitation[]
}

export type PrepareBookToolsInput = {
  resources: ResourceRef[]
  askLongTextConsent?: (charCount: number) => Promise<boolean>
  onPreprocess?: (state: ChatPreprocessState) => void
  onRelatedReasoning?: (reasoning?: string) => void | Promise<void>
  signal?: AbortSignal
}

export type ChatServiceDeps = {
  client: ILlmClient
  storage: ILlmChatStorage
  getOwnerId: () => Promise<string>
  getUiLanguage?: () => string
  prepareBookTools?: (input: PrepareBookToolsInput) => Promise<PreparedBookTools | undefined>
}

export type SendChatInput = {
  chatId: string
  text: string
  images?: string[]
  quote?: DocumentCitation
  /** Book-image surroundings. Included in the model request only. */
  imageContext?: string
  documents?: ResourceRef[]
  simpleIds?: string[]
  responseLanguage?: string
  displayInput?: string
  deeperKind?: DeeperKind
}

export type RegenerateChatInput = {
  chatId: string
  messageId: string
  documents?: ResourceRef[]
  simpleIds?: string[]
  responseLanguage?: string
}

export type SendChatCallbacks = {
  onUser?: (message: LlmMessage) => void
  onAssistant?: (message: LlmMessage) => void
  onChat?: (chat: LlmChat) => void
  onPreprocess?: (state: ChatPreprocessState) => void
  askLongTextConsent?: (charCount: number) => Promise<boolean>
}

export type ChatService = {
  createChat: (input?: { scope?: ChatScope; title?: string }) => Promise<LlmChat>
  getChat: (chatId: string) => Promise<LlmChat | undefined>
  loadMessages: (chatId: string) => Promise<LlmMessage[]>
  updateScope: (chatId: string, scope: ChatScope) => Promise<LlmChat | undefined>
  renameChat: (chatId: string, title: string) => Promise<LlmChat | undefined>
  deleteChat: (chatId: string) => Promise<void>
  search: (
    options: Omit<DataSearchOptions, 'ownerId'> & { ownerId?: string },
    simpleId?: string,
  ) => Promise<PagingLlmChats>
  countAssistantReplies: (chatIds: string[]) => Promise<Record<string, number>>
  listByResource: (simpleId: string) => Promise<LlmChat[]>
  getLastChatId: (simpleId: string) => Promise<string | undefined>
  saveLastChatId: (simpleId: string, chatId: string) => Promise<void>
  send: (input: SendChatInput, callbacks?: SendChatCallbacks) => Promise<LlmMessage>
  regenerate: (input: RegenerateChatInput, callbacks?: SendChatCallbacks) => Promise<LlmMessage>
  deleteMessage: (chatId: string, messageId: string) => Promise<void>
  cancel: (taskId?: string) => Promise<void>
  cancelChat: (chatId: string) => Promise<void>
}

const asAiMessage = (message: StoredLlmMessage): LlmMessage => message as LlmMessage

const fallbackTitle = (text?: string) => {
  const trimmed = text?.replace(/\s+/g, ' ').trim() ?? ''
  if (!trimmed) {
    return 'New chat'
  }
  return trimmed.length > TITLE_MAX_CHARS ? `${trimmed.slice(0, TITLE_MAX_CHARS)}…` : trimmed
}

const messageInputText = (input: LlmMessage['input']) => {
  if (typeof input === 'string') {
    return input
  }
  return input
    .filter((part): part is ChatCompletionContentPart & { type: 'text' } => part.type === 'text')
    .map((part) => part.text ?? '')
    .join('\n')
}

const uniqueCitations = (citations: DocumentCitation[] | undefined) => {
  return (citations ?? []).filter((item, index, all) => {
    return !!item && all.findIndex((other) => other.id === item.id) === index
  })
}

const inputImages = (input: LlmMessage['input']): string[] => {
  if (!Array.isArray(input)) {
    return []
  }
  return input
    .filter((part): part is ChatCompletionContentPart & { type: 'image_url' } => part.type === 'image_url')
    .map((part) => part.image_url?.url)
    .filter((url): url is string => !!url)
}

const toUserInput = (text: string, images?: string[]): LlmMessage['input'] => {
  const urls = (images ?? []).filter(Boolean)
  if (urls.length === 0) {
    return text
  }
  const parts: ChatCompletionContentPart[] = []
  if (text.trim()) {
    parts.push({ type: 'text', text })
  }
  for (const url of urls) {
    parts.push({ type: 'image_url', image_url: { url } })
  }
  return parts
}

const toUserApiContent = (
  text: string,
  images: string[] | undefined,
  quote?: DocumentCitation,
  imageContext?: string,
): string | ChatCompletionContentPart[] => {
  const focus = quote?.snippet?.trim()
  const context = imageContext?.trim()
  const chunks = [text.trim()]
  if (focus) {
    chunks.push(`Passage the reader is asking about:\n${focus}`)
  }
  if (context) {
    chunks.push(
      `Surrounding text of the attached image (context, not the answer source):\n${context}`,
    )
  }
  const body = chunks.filter(Boolean).join('\n\n')
  const urls = (images ?? []).filter(Boolean)
  if (urls.length === 0) {
    return body
  }
  const parts: ChatCompletionContentPart[] = []
  if (body.trim()) {
    parts.push({ type: 'text', text: body })
  }
  for (const url of urls) {
    parts.push({ type: 'image_url', image_url: { url } })
  }
  return parts
}

const resolveSearchResources = (
  chat: LlmChat,
  input: { simpleIds?: string[]; documents?: ResourceRef[] },
): ResourceRef[] => {
  const fromInput = (input.simpleIds ?? []).filter(Boolean)
  const fromScope = chat.scope?.simpleIds?.filter(Boolean) ?? []
  const ids = fromInput.length > 0 ? [...new Set(fromInput)] : [...new Set(fromScope)]
  const byId = new Map((input.documents ?? []).map((item) => [item.simpleId, item]))
  return ids.map(
    (simpleId) =>
      byId.get(simpleId) ?? {
        simpleId: simpleId,
        title: simpleId,
      },
  )
}

const withoutMessageIds = (chat: LlmChat): LlmChat => {
  const { messageIds: _unused, ...rest } = chat as LlmChat & { messageIds?: string[] }
  return rest
}

export const createChatService = (deps: ChatServiceDeps): ChatService => {
  const taskByChat = new Map<string, string>()
  const abortByChat = new Map<string, AbortController>()
  let relatedEpoch = 0
  let lastStamp = 0

  const nextStamp = () => {
    const t = Date.now()
    lastStamp = t <= lastStamp ? lastStamp + 1 : t
    return lastStamp
  }

  const owner = () => deps.getOwnerId()

  const persistChat = async (chat: LlmChat) => {
    const next: StoredLlmChat = {
      ...withoutMessageIds(chat),
      updatedAt: Date.now(),
    }
    await deps.storage.putChat(await owner(), next)
    return next
  }

  const persistMessage = async (message: LlmMessage) => {
    const next: StoredLlmMessage = { ...message }
    await deps.storage.putMessage(await owner(), next)
    return next
  }

  const createChat: ChatService['createChat'] = async (input) => {
    const now = Date.now()
    const chat: LlmChat = {
      id: getRandomId(true),
      type: 'chat',
      title: input?.title || fallbackTitle(),
      createdAt: now,
      updatedAt: now,
      scope: {
        simpleIds: [...(input?.scope?.simpleIds ?? [])].filter(Boolean),
      },
    }
    await persistChat(chat)
    return chat
  }

  const getChat: ChatService['getChat'] = async (chatId) =>
    deps.storage.getChat(await owner(), chatId)

  const loadMessages: ChatService['loadMessages'] = async (chatId) => {
    const ownerId = await owner()
    const messages = (await deps.storage.listMessages(ownerId, chatId)).map(asAiMessage)
    for (const message of messages) {
      if (message.state !== 'generating') {
        continue
      }
      message.state = 'error'
      await persistMessage(message)
    }
    return orderChatMessages(messages)
  }

  const updateScope: ChatService['updateScope'] = async (chatId, scope) => {
    const chat = await getChat(chatId)
    if (!chat) {
      return undefined
    }
    chat.scope = { simpleIds: [...new Set(scope.simpleIds.filter(Boolean))] }
    return persistChat(chat)
  }

  const renameChat: ChatService['renameChat'] = async (chatId, title) => {
    const chat = await getChat(chatId)
    if (!chat) {
      return undefined
    }
    chat.title = title.trim()
    chat.titleIsModifiedByUser = true
    chat.titleIsModified = true
    return persistChat(chat)
  }

  const deleteChat: ChatService['deleteChat'] = async (chatId) => {
    await deps.storage.deleteChat(await owner(), chatId)
  }

  const search: ChatService['search'] = async (options, simpleId) => {
    const ownerId = options.ownerId ?? (await owner())
    return deps.storage.search({ ...options, ownerId }, simpleId)
  }

  const countAssistantReplies: ChatService['countAssistantReplies'] = async (chatIds) =>
    deps.storage.countAssistantReplies(await owner(), chatIds)

  const listByResource: ChatService['listByResource'] = async (simpleId) =>
    deps.storage.listByResource(await owner(), simpleId)

  const getLastChatId: ChatService['getLastChatId'] = async (simpleId) =>
    deps.storage.getLastChatId(await owner(), simpleId)

  const saveLastChatId: ChatService['saveLastChatId'] = async (simpleId, chatId) => {
    await deps.storage.saveLastChatId(await owner(), simpleId, chatId)
  }

  const tryAutoUpdateTitle = async (chat: LlmChat, seed: string) => {
    if (chat.titleIsModified || chat.titleIsModifiedByUser) {
      return chat
    }
    const messages = await loadMessages(chat.id)
    const history = messages
      .filter((item) => item.role === 'user' || item.role === 'assistant')
      .slice(-6)
      .map((item) => {
        const userDisplay = item.contents?.find(
          (part): part is Extract<typeof part, { type: 'user' }> => part.type === 'user',
        )?.displayInput
        const userText = userDisplay?.trim() || messageInputText(item.input)
        return `${item.role}: ${item.role === 'user' ? userText : item.content}`
      })
      .join('\n')
    try {
      const resolved = await deps.client.resolveModel(seed)
      const result = await deps.client.complete({
        taskId: getRandomId(true),
        platformId: resolved.platformId,
        model: resolved.model,
        purpose: 'chat',
        quotaNotice: 'none',
        messages: [
          {
            role: 'system',
            content: 'Generate a short chat title. Reply with the title only.',
          },
          {
            role: 'user',
            content: `${history}\n\nWrite a title within ${TITLE_MAX_CHARS} characters.`,
          },
        ],
        body: { stream: false },
      })
      const title = result.content?.replace(/\s+/g, ' ').trim()
      if (result.success && title) {
        const latest = await getChat(chat.id)
        if (latest && !latest.titleIsModified && !latest.titleIsModifiedByUser) {
          latest.title = title.slice(0, TITLE_MAX_CHARS)
          latest.titleIsModified = true
          return persistChat(latest)
        }
      }
    } catch {
      // keep the seed title
    }
    return chat
  }

  const generateReply = async (
    input: {
      chat: LlmChat
      userMessage: LlmMessage
      assistantMessage: LlmMessage
      documents?: ResourceRef[]
      simpleIds?: string[]
      responseLanguage?: string
      imageContext?: string
      deeperKind?: DeeperKind
    },
    callbacks?: SendChatCallbacks,
  ) => {
    const epoch = ++relatedEpoch
    const { chat, userMessage, assistantMessage } = input
    const text = messageInputText(userMessage.input)
    const images = inputImages(userMessage.input)
    const quote = uniqueCitations(userMessage.citations)[0]
    const history = await loadMessages(chat.id)
    const prior = history.filter((item) => item.id !== assistantMessage.id && item.id !== userMessage.id)
    const historyParams = messagesToChatHistory(prior)
    const userContent = toUserApiContent(text, images, quote, input.imageContext)
    const promptMessages = dropConsecutiveUserMessages([
      ...historyParams,
      { role: 'user', content: userContent },
    ])
    const searchResources = resolveSearchResources(chat, {
      simpleIds: input.simpleIds,
      documents: input.documents,
    })
    const abort = new AbortController()
    abortByChat.set(chat.id, abort)
    let taskId: string | undefined
    let lastUiFlush = 0
    const publishAssistant = (force = false) => {
      const now = Date.now()
      if (!force && now - lastUiFlush <= UI_FLUSH_MS) {
        return
      }
      lastUiFlush = now
      callbacks?.onAssistant?.({ ...assistantMessage })
    }
    let bookTools: PreparedBookTools | undefined
    let resolvedModel:
      | { platformId: string; model: string }
      | undefined
    let replyBlocked = false
    try {
      if (deps.prepareBookTools && searchResources.length > 0) {
        try {
          bookTools = await deps.prepareBookTools({
            resources: searchResources,
            askLongTextConsent: callbacks?.askLongTextConsent,
            onPreprocess: callbacks?.onPreprocess,
            signal: abort.signal,
            onRelatedReasoning: (reasoning) => {
              if (reasoning) {
                assistantMessage.reasoningContent = reasoning
                assistantMessage.state = 'generating'
                publishAssistant()
              }
            },
          })
        } finally {
          callbacks?.onPreprocess?.({ phase: 'idle' })
        }
      }
      throwIfAborted(abort.signal)
      const toolResources = bookTools ? bookTools.resources : searchResources
      const messages: ChatCompletionMessageParam[] = [
        {
          role: 'system',
          content: buildChatSystemPrompt({
            documents: toolResources,
            unanalyzedBooks: bookTools?.unanalyzedBooks,
            language: input.responseLanguage,
            uiLanguage: deps.getUiLanguage?.() || input.responseLanguage,
            hasSelectionFocus: !!quote?.snippet,
            hasBookTools: !!bookTools?.tools?.length,
            hasCurrentImages: images.length > 0,
            hasImageContext: !!input.imageContext?.trim(),
            deeperKind: input.deeperKind ?? readDeeperKind(userMessage),
          }),
        },
        ...promptMessages.slice(-HISTORY_COUNT),
      ]

      taskId = getRandomId(true)
      taskByChat.set(chat.id, taskId)
      const resolved = await deps.client.resolveModel(userContent, messages)
      resolvedModel = { platformId: resolved.platformId, model: resolved.model }
      assistantMessage.model = resolved.model
      const result = await deps.client.complete(
        {
          taskId,
          platformId: resolved.platformId,
          model: resolved.model,
          purpose: resolved.capability === 'vision' ? 'vision' : 'chat',
          messages,
          responseLanguage: input.responseLanguage,
          signal: abort.signal,
          body: bookTools?.tools?.length ? { tools: bookTools.tools } : undefined,
        },
        {
          getExternalReasoningPrefix: () => assistantMessage.reasoningContent ?? '',
          executeToolCall: bookTools?.executeToolCall,
          onChunk: (event) => {
            if (event.content != null) {
              assistantMessage.content = event.content
            }
            if (event.reasoningContent != null) {
              assistantMessage.reasoningContent = event.reasoningContent
            }
            assistantMessage.state = 'generating'
            publishAssistant()
          },
        },
      )
      replyBlocked = isBlockedFinishReason(result.finishReason)
      assistantMessage.content = result.content || assistantMessage.content
      assistantMessage.reasoningContent = result.reasoningContent ?? assistantMessage.reasoningContent
      assistantMessage.usage = result.usage
      assistantMessage.requestId = result.requestId
      assistantMessage.contents = result.contents
      const availableCitations = bookTools?.getCitations() ?? []
      assistantMessage.content = stripUnmatchedCitationRefs(
        assistantMessage.content,
        availableCitations,
      )
      assistantMessage.citations = resolveMessageCitations(
        assistantMessage.content,
        availableCitations,
      )
      assistantMessage.state = result.success ? 'done' : 'error'
      if (!result.success) {
        assistantMessage.error = 'Failed to generate a reply'
      }
    } catch (error) {
      assistantMessage.state = 'error'
      assistantMessage.error = isSummaryAbortError(error)
        ? SUMMARY_CANCELLED_MESSAGE
        : error instanceof Error
          ? error.message
          : String(error)
    } finally {
      if (abortByChat.get(chat.id) === abort) {
        abortByChat.delete(chat.id)
      }
      if (taskId && taskByChat.get(chat.id) === taskId) {
        taskByChat.delete(chat.id)
      }
    }

    await persistMessage(assistantMessage)
    const savedChat = await persistChat(chat)
    publishAssistant(true)
    callbacks?.onChat?.(savedChat)
    if (assistantMessage.state === 'done' && resolvedModel && assistantMessage.content.trim() && !replyBlocked) {
      void applyRelatedQuestions({
        epoch,
        chat: savedChat,
        assistantMessage,
        userContent,
        historyParams,
        responseLanguage: input.responseLanguage,
        platformId: resolvedModel.platformId,
        model: resolvedModel.model,
        callbacks,
      })
    }
    if (assistantMessage.state === 'done') {
      const titled = await tryAutoUpdateTitle(savedChat, text)
      callbacks?.onChat?.(titled)
    }
    return assistantMessage
  }

  const applyRelatedQuestions = async (input: {
    epoch: number
    chat: LlmChat
    assistantMessage: LlmMessage
    userContent: string | ChatCompletionContentPart[]
    historyParams: ChatCompletionMessageParam[]
    responseLanguage?: string
    platformId: string
    model: string
    callbacks?: SendChatCallbacks
  }) => {
    const questions = await fetchRelatedQuestions({
      client: deps.client,
      platformId: input.platformId,
      model: input.model,
      history: [
        ...input.historyParams,
        { role: 'user', content: input.userContent },
        { role: 'assistant', content: input.assistantMessage.content },
      ],
      language: input.responseLanguage
        ? { code: input.responseLanguage, title: input.responseLanguage }
        : undefined,
      responseLanguage: input.responseLanguage,
    })
    if (!questions?.length || input.epoch !== relatedEpoch) {
      return
    }
    const latest = await loadMessages(input.chat.id)
    if (lastAssistantMessage(latest)?.id !== input.assistantMessage.id) {
      return
    }
    const stored = await deps.storage.getMessage(await owner(), input.assistantMessage.id)
    if (!stored || stored.state !== 'done') {
      return
    }
    const next = asAiMessage(stored)
    next.relatedQuestions = questions
    input.assistantMessage.relatedQuestions = questions
    await persistMessage(next)
    input.callbacks?.onAssistant?.({ ...next })
  }

  const send: ChatService['send'] = async (input, callbacks) => {
    const chat = await getChat(input.chatId)
    if (!chat) {
      throw new Error('Chat not found')
    }
    const now = nextStamp()
    const displayInput = input.displayInput?.trim()
    if (displayInput && !chat.titleIsModified && !chat.titleIsModifiedByUser) {
      chat.title = fallbackTitle(displayInput)
    }
    const userMessage: LlmMessage = {
      id: getRandomId(true),
      chatId: chat.id,
      createdAt: now,
      role: 'user',
      input: toUserInput(input.text, input.images),
      content: '',
      state: 'done',
      citations: input.quote ? uniqueCitations([input.quote]) : undefined,
      contents: displayInput || input.deeperKind
        ? [{
            type: 'user',
            content: input.text,
            ...(displayInput ? { displayInput } : {}),
            ...(input.deeperKind ? { deeperKind: input.deeperKind } : {}),
          }]
        : undefined,
    }
    const assistantMessage: LlmMessage = {
      id: getRandomId(true),
      chatId: chat.id,
      createdAt: nextStamp(),
      role: 'assistant',
      input: input.text,
      content: '',
      state: 'generating',
      inputMessageId: userMessage.id,
    }
    await persistMessage(userMessage)
    await persistMessage(assistantMessage)
    await persistChat(chat)
    callbacks?.onUser?.(userMessage)
    callbacks?.onAssistant?.({ ...assistantMessage })
    callbacks?.onChat?.(chat)
    return generateReply(
      {
        chat,
        userMessage,
        assistantMessage,
        documents: input.documents,
        simpleIds: input.simpleIds,
        responseLanguage: input.responseLanguage,
        imageContext: input.imageContext,
        deeperKind: input.deeperKind,
      },
      callbacks,
    )
  }

  const regenerate: ChatService['regenerate'] = async (input, callbacks) => {
    const chat = await getChat(input.chatId)
    if (!chat) {
      throw new Error('Chat not found')
    }
    const history = await loadMessages(chat.id)
    const target = history.find((item) => item.id === input.messageId)
    if (!target) {
      throw new Error('Message not found')
    }
    const userMessage =
      target.role === 'user'
        ? target
        : history.find((item) => item.id === target.inputMessageId)
    if (!userMessage || userMessage.role !== 'user') {
      throw new Error('User message not found')
    }
    let assistantMessage =
      target.role === 'assistant'
        ? target
        : history.find((item) => item.role === 'assistant' && item.inputMessageId === userMessage.id)
    if (!assistantMessage) {
      assistantMessage = {
        id: getRandomId(true),
        chatId: chat.id,
        createdAt: nextStamp(),
        role: 'assistant',
        input: messageInputText(userMessage.input),
        content: '',
        state: 'generating',
        inputMessageId: userMessage.id,
      }
    } else {
      assistantMessage.content = ''
      assistantMessage.reasoningContent = undefined
      assistantMessage.displayReasoningContent = undefined
      assistantMessage.error = undefined
      assistantMessage.citations = undefined
      assistantMessage.contents = undefined
      assistantMessage.usage = undefined
      assistantMessage.requestId = undefined
      assistantMessage.relatedQuestions = undefined
      assistantMessage.state = 'generating'
    }
    await persistMessage(assistantMessage)
    await persistChat(chat)
    callbacks?.onAssistant?.({ ...assistantMessage })
    callbacks?.onChat?.(chat)
    return generateReply(
      {
        chat,
        userMessage,
        assistantMessage,
        documents: input.documents,
        simpleIds: input.simpleIds,
        responseLanguage: input.responseLanguage,
      },
      callbacks,
    )
  }

  const deleteMessage: ChatService['deleteMessage'] = async (chatId, messageId) => {
    const chat = await getChat(chatId)
    const ownerId = await owner()
    const history = await deps.storage.listMessages(ownerId, chatId)
    const target = history.find((item) => item.id === messageId)
    const ids = [messageId]
    if (target?.role === 'user') {
      for (const item of history) {
        if (
          item.role === 'assistant' &&
          item.inputMessageId === target.id &&
          item.state !== 'done'
        ) {
          ids.push(item.id)
        }
      }
    }
    await deps.storage.deleteMessages(ownerId, ids)
    if (!chat) {
      return
    }
    await persistChat(chat)
  }

  const forgetTask = (taskId: string) => {
    for (const [chatId, id] of taskByChat) {
      if (id === taskId) {
        taskByChat.delete(chatId)
      }
    }
  }

  const abortChat = (chatId: string) => {
    abortByChat.get(chatId)?.abort()
  }

  const cancel: ChatService['cancel'] = async (taskId) => {
    if (taskId) {
      for (const [chatId, id] of taskByChat) {
        if (id === taskId) {
          abortChat(chatId)
        }
      }
      await deps.client.cancel(taskId)
      forgetTask(taskId)
      return
    }
    for (const chatId of abortByChat.keys()) {
      abortChat(chatId)
    }
    if (taskByChat.size === 1) {
      const only = [...taskByChat.values()][0]
      await deps.client.cancel(only)
      taskByChat.clear()
      return
    }
    await deps.client.cancelAll()
    taskByChat.clear()
  }

  const cancelChat: ChatService['cancelChat'] = async (chatId) => {
    abortChat(chatId)
    const taskId = taskByChat.get(chatId)
    if (!taskId) {
      return
    }
    await deps.client.cancel(taskId)
    taskByChat.delete(chatId)
  }

  return {
    createChat,
    getChat,
    loadMessages,
    updateScope,
    renameChat,
    deleteChat,
    search,
    countAssistantReplies,
    listByResource,
    getLastChatId,
    saveLastChatId,
    send,
    regenerate,
    deleteMessage,
    cancel,
    cancelChat,
  }
}
