import type { DocumentCitation } from './citation'

export type ChatScope = {
  simpleIds: string[]
}

export type LlmChatType = 'chat' | (string & {})

export type LlmChat = {
  id: string
  type: LlmChatType
  title: string
  titleIsModifiedByUser?: boolean
  titleIsModified?: boolean
  createdAt: number
  updatedAt: number
  scope: ChatScope
}

export type MessageRole = 'developer' | 'system' | 'user' | 'assistant' | 'tool' | 'function'

export type LlmMessageState = 'loading' | 'done' | 'error' | 'generating'

export type PersistedChatContentPart = {
  type: string
  text?: string
}

export type PersistedMessageContentPart = {
  type: string
  displayInput?: string
  content?: unknown
}

export type PersistedTokenUsage = {
  total_tokens?: number
  prompt_tokens?: number
  completion_tokens?: number
  prompt_tokens_details?: {
    cached_tokens?: number
  }
}

export type LlmMessage = {
  id: string
  chatId: string
  createdAt?: number
  model?: string
  role: MessageRole
  input: string | PersistedChatContentPart[]
  content: string
  reasoningContent?: string
  displayReasoningContent?: boolean
  contents?: PersistedMessageContentPart[]
  inputMessageId?: string
  usage?: PersistedTokenUsage
  requestId?: string
  state?: LlmMessageState
  error?: string
  /** Locations of fragments this message actually cites, not the full retrieval set. */
  citations?: DocumentCitation[]
  relatedQuestions?: string[]
}

export type ChatMessageLike = {
  id: string
  chatId: string
  createdAt?: number
  role: MessageRole
  input: string | Array<{ type: string; text?: string }>
  content: string
  contents?: Array<{ type: string; displayInput?: string }>
  inputMessageId?: string
}

export const collectChatSimpleIds = (chat: Pick<LlmChat, 'scope'>): string[] => {
  const ids = new Set<string>()
  for (const id of chat.scope?.simpleIds ?? []) {
    if (id) {
      ids.add(id)
    }
  }
  return [...ids]
}

const SNIPPET_BEFORE = 24
const SNIPPET_AFTER = 48

const storedInputText = (input: ChatMessageLike['input']) => {
  if (typeof input === 'string') {
    return input
  }
  return input.flatMap((part) => (part.type === 'text' ? [part.text ?? ''] : [])).join('\n')
}

const visibleUserInput = (message: ChatMessageLike) => {
  const displayInput = message.contents?.find((part) => part.type === 'user')?.displayInput
  if (displayInput?.trim()) {
    return displayInput.trim()
  }
  return storedInputText(message.input)
}

const visibleSearchText = (message: ChatMessageLike) => {
  if (message.role === 'assistant') {
    return message.content ?? ''
  }
  if (message.role === 'user') {
    return visibleUserInput(message)
  }
  return ''
}

const snippetAround = (text: string, index: number, length: number) => {
  const start = Math.max(0, index - SNIPPET_BEFORE)
  const end = Math.min(text.length, index + length + SNIPPET_AFTER)
  let snippet = text.slice(start, end).replace(/\s+/g, ' ').trim()
  if (start > 0) {
    snippet = `…${snippet}`
  }
  if (end < text.length) {
    snippet = `${snippet}…`
  }
  return snippet
}

export type LlmMessageSearchHit = {
  chatId: string
  messageId: string
  role: MessageRole
  snippet: string
  createdAt?: number
  occurrence: number
}

/** One hit per non-overlapping keyword occurrence in the text shown in the bubble. */
export const collectMessageSearchHits = (message: ChatMessageLike, needle: string): LlmMessageSearchHit[] => {
  const keyword = needle.trim().toLowerCase()
  const text = visibleSearchText(message)
  if (!keyword || !text || !message.id || !message.chatId) {
    return []
  }
  const lower = text.toLowerCase()
  const hits: LlmMessageSearchHit[] = []
  let from = 0
  let occurrence = 0
  while (from < lower.length) {
    const index = lower.indexOf(keyword, from)
    if (index < 0) {
      break
    }
    hits.push({
      chatId: message.chatId,
      messageId: message.id,
      role: message.role,
      snippet: snippetAround(text, index, keyword.length),
      createdAt: message.createdAt,
      occurrence,
    })
    occurrence += 1
    from = index + keyword.length
  }
  return hits
}

const roleRank = (role: MessageRole | undefined) => {
  if (role === 'user') {
    return 0
  }
  if (role === 'assistant') {
    return 1
  }
  return 2
}

const turnKey = (message: ChatMessageLike) => {
  if (message.role === 'assistant' && message.inputMessageId) {
    return message.inputMessageId
  }
  return message.id
}

const turnBounds = (messages: ChatMessageLike[], key: string) => {
  let min = Number.POSITIVE_INFINITY
  let max = 0
  for (const message of messages) {
    if (turnKey(message) !== key) {
      continue
    }
    const time = message.createdAt
    if (time == null) {
      continue
    }
    if (time < min) {
      min = time
    }
    if (time > max) {
      max = time
    }
  }
  return {
    start: Number.isFinite(min) ? min : 0,
    end: max,
  }
}

export const compareChatMessages = <T extends ChatMessageLike>(
  left: T,
  right: T,
  all: T[] = [left, right],
) => {
  const leftKey = turnKey(left)
  const rightKey = turnKey(right)
  if (leftKey !== rightKey) {
    const leftTime = turnBounds(all, leftKey)
    const rightTime = turnBounds(all, rightKey)
    if (leftTime.start !== rightTime.start) {
      return leftTime.start - rightTime.start
    }
    if (leftTime.end !== rightTime.end) {
      return leftTime.end - rightTime.end
    }
    return leftKey.localeCompare(rightKey)
  }
  const rank = roleRank(left.role) - roleRank(right.role)
  if (rank !== 0) {
    return rank
  }
  const time = (left.createdAt ?? 0) - (right.createdAt ?? 0)
  if (time !== 0) {
    return time
  }
  return (left.id ?? '').localeCompare(right.id ?? '')
}

export const orderChatMessages = <T extends ChatMessageLike>(messages: T[]) => {
  if (!messages.length) {
    return []
  }
  return [...messages].sort((left, right) => compareChatMessages(left, right, messages))
}

export const lastAssistantMessage = <T extends ChatMessageLike>(messages: T[]) => {
  const ordered = orderChatMessages(messages)
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    if (ordered[index]?.role === 'assistant') {
      return ordered[index]
    }
  }
  return undefined
}
