import type { LlmChat, LlmMessage, MessageRole } from '@/ai/chat/types'
import type { DataSearchOptions, StorageOrigin } from './IStorage'
import type { Syncable } from './SyncMeta'

export type StoredLlmChat = Syncable<LlmChat>
export type StoredLlmMessage = Syncable<LlmMessage>

export type LlmMessageSearchHit = {
  chatId: string
  messageId: string
  role: MessageRole
  snippet: string
  createdAt?: number
  occurrence: number
}

export type PagingLlmChats = {
  chats: StoredLlmChat[]
  total: number
  hits?: LlmMessageSearchHit[]
}

export type LlmLastChat = {
  simpleId: string
  chatId: string
}

export type StoredLlmLastChat = Syncable<LlmLastChat>

/**
 * Query methods also include rows stored with empty `ownerId` so pre-login
 * chats remain visible after sign-in. When the same id exists under both
 * owners, the signed-in row wins.
 */
export type ILlmChatStorage = {
  getChat: (ownerId: string, chatId: string) => Promise<StoredLlmChat | undefined>
  putChat: (ownerId: string, chat: StoredLlmChat, from?: StorageOrigin) => Promise<void>
  deleteChat: (ownerId: string, chatId: string, from?: StorageOrigin) => Promise<void>
  listByOwner: (ownerId: string) => Promise<StoredLlmChat[]>
  listByResource: (ownerId: string, simpleId: string) => Promise<StoredLlmChat[]>
  search: (options: DataSearchOptions, simpleId?: string) => Promise<PagingLlmChats>

  getMessage: (ownerId: string, messageId: string) => Promise<StoredLlmMessage | undefined>
  putMessage: (ownerId: string, message: StoredLlmMessage, from?: StorageOrigin) => Promise<void>
  deleteMessages: (ownerId: string, messageIds: string[], from?: StorageOrigin) => Promise<void>
  listMessages: (ownerId: string, chatId: string) => Promise<StoredLlmMessage[]>
  listMessagesByOwner: (ownerId: string) => Promise<StoredLlmMessage[]>
  countAssistantReplies: (ownerId: string, chatIds: string[]) => Promise<Record<string, number>>

  getLastChatId: (ownerId: string, simpleId: string) => Promise<string | undefined>
  putLastChat: (ownerId: string, chat: StoredLlmLastChat, from?: StorageOrigin) => Promise<void>
  saveLastChatId: (
    ownerId: string,
    simpleId: string,
    chatId: string,
    from?: StorageOrigin,
  ) => Promise<void>
  listLastChats: (ownerId: string) => Promise<StoredLlmLastChat[]>
  deleteLastChat: (ownerId: string, simpleId: string, from?: StorageOrigin) => Promise<void>
}
