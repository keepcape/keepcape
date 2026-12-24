import type { IKVStorage } from '@/storage/IKVStorage'
import type {
  ILlmChatStorage,
  PagingLlmChats,
  StoredLlmChat,
  StoredLlmLastChat,
  StoredLlmMessage,
} from '@/storage/ILlmChatStorage'
import type { DataSearchOptions, StorageOrigin } from '@/storage/IStorage'
import { TableNames } from '@/storage/TableNames'
import {
  clearSyncingData,
  deleteChangePayload,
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
      await stampLocalSyncMeta(payload, this.options.owner)
      resolvedOwnerId = payload.ownerId ?? ownerId
      await clearSyncingData(this.kv, TableNames.LlmChatsTableName, chat.id)
    }
    await this.storage.putChat(resolvedOwnerId, payload, from)
    emitTableChange(this.options.events, TableNames.LlmChatsTableName, 'set', { key: chat.id, content: chat }, from)
  }

  deleteChat = async (ownerId: string, chatId: string, from?: StorageOrigin) => {
    const existing = await this.storage.getChat(ownerId, chatId)
    await this.storage.deleteChat(ownerId, chatId, from)
    emitTableChange(
      this.options.events,
      TableNames.LlmChatsTableName,
      'delete',
      deleteChangePayload(chatId, existing),
      from,
    )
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
      await stampLocalSyncMeta(payload, this.options.owner)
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
    const existing = await Promise.all(
      messageIds.map((messageId) => this.storage.getMessage(ownerId, messageId)),
    )
    await this.storage.deleteMessages(ownerId, messageIds, from)
    for (let index = 0; index < messageIds.length; index += 1) {
      const messageId = messageIds[index]
      if (!messageId) {
        continue
      }
      emitTableChange(
        this.options.events,
        TableNames.LlmMessagesTableName,
        'delete',
        deleteChangePayload(messageId, existing[index]),
        from,
      )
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
      await stampLocalSyncMeta(payload, this.options.owner)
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
    const [chatId, rows] = await Promise.all([
      this.storage.getLastChatId(ownerId, simpleId),
      this.storage.listLastChats(ownerId),
    ])
    const existing = rows.find((item) => item.simpleId === simpleId)
    await this.storage.deleteLastChat(ownerId, simpleId, from)
    if (!chatId) {
      return
    }
    emitTableChange(
      this.options.events,
      TableNames.LlmLastChatsTableName,
      'delete',
      deleteChangePayload(simpleId, existing),
      from,
    )
  }
}
