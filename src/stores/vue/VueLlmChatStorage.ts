import type { IKVStorage } from '@/storage/IKVStorage'
import type {
  ILlmChatStorage,
  PagingLlmChats,
  StoredLlmChat,
  StoredLlmLastChat,
  StoredLlmMessage,
} from '@/storage/ILlmChatStorage'
import type { DataSearchOptions, StorageOrigin } from '@/storage/IStorage'
import { TableNames } from '../TableNames'
import {
  clearSyncingData,
  emitTableChange,
  stampLocalSyncMeta,
  toStorageValue,
  type VueStorageOptions,
} from './vueStorageShared'

/**
 * Vue-aware {@link ILlmChatStorage} decorator.
 * Unwraps reactive proxies, stamps local sync metadata, and emits table change events.
 */
export class VueLlmChatStorage implements ILlmChatStorage {
  constructor(
    private readonly storage: ILlmChatStorage,
    private readonly kv: IKVStorage,
    private readonly options: VueStorageOptions = {},
  ) {}

  getChat = (ownerId: string, chatId: string) => this.storage.getChat(ownerId, chatId)

  putChat = async (ownerId: string, chat: StoredLlmChat, from?: StorageOrigin) => {
    const payload = toStorageValue(chat)
    let resolvedOwnerId = ownerId
    if (from !== 'server') {
      await stampLocalSyncMeta(payload, this.options.account)
      resolvedOwnerId = payload.ownerId ?? ownerId
      await clearSyncingData(this.kv, TableNames.LlmChatsTableName, chat.id)
    }
    await this.storage.putChat(resolvedOwnerId, payload, from)
    emitTableChange(this.options.events, TableNames.LlmChatsTableName, 'set', { key: chat.id, content: chat }, from)
  }

  deleteChat = async (ownerId: string, chatId: string, from?: StorageOrigin) => {
    await this.storage.deleteChat(ownerId, chatId, from)
    emitTableChange(this.options.events, TableNames.LlmChatsTableName, 'delete', { key: chatId }, from)
  }

  listByOwner = (ownerId: string) => this.storage.listByOwner(ownerId)

  listByResource = (ownerId: string, simpleId: string) =>
    this.storage.listByResource(ownerId, simpleId)

  search = (options: DataSearchOptions, simpleId?: string): Promise<PagingLlmChats> =>
    this.storage.search(options, simpleId)

  getMessage = (ownerId: string, messageId: string) => this.storage.getMessage(ownerId, messageId)

  putMessage = async (ownerId: string, message: StoredLlmMessage, from?: StorageOrigin) => {
    const payload = toStorageValue(message)
    let resolvedOwnerId = ownerId
    if (from !== 'server') {
      await stampLocalSyncMeta(payload, this.options.account)
      resolvedOwnerId = payload.ownerId ?? ownerId
      await clearSyncingData(this.kv, TableNames.LlmMessagesTableName, message.id)
    }
    await this.storage.putMessage(resolvedOwnerId, payload, from)
    emitTableChange(
      this.options.events,
      TableNames.LlmMessagesTableName,
      'set',
      { key: message.id, content: message },
      from,
    )
  }

  deleteMessages = async (ownerId: string, messageIds: string[], from?: StorageOrigin) => {
    await this.storage.deleteMessages(ownerId, messageIds, from)
    for (const messageId of messageIds) {
      emitTableChange(this.options.events, TableNames.LlmMessagesTableName, 'delete', { key: messageId }, from)
    }
  }

  listMessages = (ownerId: string, chatId: string) => this.storage.listMessages(ownerId, chatId)

  listMessagesByOwner = (ownerId: string) => this.storage.listMessagesByOwner(ownerId)

  countAssistantReplies = (ownerId: string, chatIds: string[]) =>
    this.storage.countAssistantReplies(ownerId, chatIds)

  getLastChatId = (ownerId: string, simpleId: string) =>
    this.storage.getLastChatId(ownerId, simpleId)

  putLastChat = async (ownerId: string, chat: StoredLlmLastChat, from?: StorageOrigin) => {
    const payload = toStorageValue(chat)
    let resolvedOwnerId = ownerId
    if (from !== 'server') {
      await stampLocalSyncMeta(payload, this.options.account)
      resolvedOwnerId = payload.ownerId ?? ownerId
      await clearSyncingData(this.kv, TableNames.LlmLastChatsTableName, chat.simpleId)
    }
    await this.storage.putLastChat(resolvedOwnerId, payload, from)
    emitTableChange(
      this.options.events,
      TableNames.LlmLastChatsTableName,
      'set',
      { key: chat.simpleId, content: payload },
      from,
    )
  }

  saveLastChatId = async (
    ownerId: string,
    simpleId: string,
    chatId: string,
    from?: StorageOrigin,
  ) => {
    await this.putLastChat(ownerId, { simpleId, chatId }, from)
  }

  listLastChats = (ownerId: string) => this.storage.listLastChats(ownerId)

  deleteLastChat = async (ownerId: string, simpleId: string, from?: StorageOrigin) => {
    const existing = await this.storage.getLastChatId(ownerId, simpleId)
    await this.storage.deleteLastChat(ownerId, simpleId, from)
    if (!existing) {
      return
    }
    emitTableChange(this.options.events, TableNames.LlmLastChatsTableName, 'delete', { key: simpleId }, from)
  }
}
