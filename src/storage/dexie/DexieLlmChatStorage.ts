import Dexie, { type Collection, type Table } from 'dexie'
import { collectChatSimpleIds } from '@/ai/chat/citations'
import { collectMessageSearchHits } from '@/ai/chat/messageSearchHits'
import { orderChatMessages } from '@/ai/chat/orderMessages'
import type { LlmChat } from '@/ai/chat/types'
import type { DataSearchOptions, StorageOrigin } from '../IStorage'
import type {
  ILlmChatStorage,
  LlmMessageSearchHit,
  PagingLlmChats,
  StoredLlmChat,
  StoredLlmLastChat,
  StoredLlmMessage,
} from '../ILlmChatStorage'
import { formatOwnerId, mergeById, ownerIdsForQuery } from '../ownerQuery'

type ChatRow = StoredLlmChat & { ownerId: string }
type MessageRow = StoredLlmMessage & { ownerId: string }
type ChatResourceRow = {
  ownerId: string
  simpleId: string
  chatId: string
}
type LastChatRow = StoredLlmLastChat & { ownerId: string }

type ChatTableSource = () => Table<ChatRow, [string, string]> | undefined
type MessageTableSource = () => Table<MessageRow, [string, string]> | undefined
type ResourceTableSource = () => Table<ChatResourceRow, [string, string, string]> | undefined
type LastChatTableSource = () => Table<LastChatRow, [string, string]> | undefined

const chatMatchesKeyword = (chat: StoredLlmChat, needle: string) => {
  if (!needle) {
    return true
  }
  return (chat.title ?? '').toLowerCase().includes(needle)
}

/**
 * IndexedDB {@link ILlmChatStorage} on dedicated Dexie object stores.
 * Resource links live in `llmChatResources` so listByResource can use a compound index.
 */
export class DexieLlmChatStorage implements ILlmChatStorage {
  constructor(
    private readonly getChats: ChatTableSource,
    private readonly getMessages: MessageTableSource,
    private readonly getResources: ResourceTableSource,
    private readonly getLastChats: LastChatTableSource,
  ) {}

  getChat = async (ownerId: string, chatId: string): Promise<StoredLlmChat | undefined> => {
    const table = this.getChats()
    const id = this.formatId(chatId)
    if (!table || !id) {
      return undefined
    }
    for (const owner of ownerIdsForQuery(ownerId)) {
      const row = await table.get([owner, id])
      if (row) {
        return row
      }
    }
    return undefined
  }

  putChat = async (ownerId: string, chat: StoredLlmChat, _from?: StorageOrigin): Promise<void> => {
    const chats = this.getChats()
    const resources = this.getResources()
    const id = this.formatId(chat?.id)
    if (!chats || !resources || !id) {
      return
    }
    const owner = formatOwnerId(ownerId)
    const { messageIds: _unused, ...chatWithoutIds } = chat as StoredLlmChat & { messageIds?: string[] }
    const simpleIds = collectChatSimpleIds(chat)
    await chats.put({
      ...chatWithoutIds,
      ownerId: owner,
      id,
      scope: { simpleIds },
    })
    await this.replaceResourceLinks(owner, id, simpleIds)
  }

  deleteChat = async (ownerId: string, chatId: string, _from?: StorageOrigin): Promise<void> => {
    const chats = this.getChats()
    const messages = this.getMessages()
    const resources = this.getResources()
    const lastChats = this.getLastChats()
    const id = this.formatId(chatId)
    if (!chats || !id) {
      return
    }
    const owner = formatOwnerId(ownerId)
    await chats.delete([owner, id])
    if (resources) {
      await resources.where('[ownerId+chatId]').equals([owner, id]).delete()
    }
    if (messages) {
      const ids = [
        ...new Set(
          (
            await Promise.all(
              ownerIdsForQuery(ownerId).map((itemOwner) =>
                messages.where('[ownerId+chatId]').equals([itemOwner, id]).toArray(),
              ),
            )
          )
            .flat()
            .map((row) => row.id),
        ),
      ]
      if (ids.length > 0) {
        for (const itemOwner of ownerIdsForQuery(ownerId)) {
          await this.deleteMessages(itemOwner, ids)
        }
      }
    }
    if (lastChats) {
      const lastRows = await lastChats
        .where('[ownerId+simpleId]')
        .between([owner, Dexie.minKey], [owner, Dexie.maxKey])
        .toArray()
      await Promise.all(
        lastRows
          .filter((row) => row.chatId === id)
          .map((row) => lastChats.delete([owner, row.simpleId])),
      )
    }
  }

  listByOwner = async (ownerId: string): Promise<StoredLlmChat[]> => {
    const chats = this.getChats()
    if (!chats) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) => this.openOwnerChatCollection(chats, owner).toArray()),
    )
    return mergeById(groups, (chat) => chat.id).sort(this.compareChatRecency)
  }

  listByResource = async (ownerId: string, simpleId: string): Promise<StoredLlmChat[]> => {
    const chats = this.getChats()
    const resources = this.getResources()
    const id = this.formatId(simpleId)
    if (!chats || !resources || !id) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map(async (owner) => {
        const links = await resources
          .where('[ownerId+simpleId+chatId]')
          .between([owner, id, Dexie.minKey], [owner, id, Dexie.maxKey])
          .toArray()
        const chatIds = [...new Set(links.map((link) => link.chatId))]
        const rows = await Promise.all(chatIds.map((chatId) => chats.get([owner, chatId])))
        return rows.filter((row): row is ChatRow => !!row)
      }),
    )
    return mergeById(groups, (chat) => chat.id).sort(this.compareChatRecency)
  }

  search = async (options: DataSearchOptions, simpleId?: string): Promise<PagingLlmChats> => {
    const empty: PagingLlmChats = { chats: [], total: 0 }
    const chats = this.getChats()
    if (!chats) {
      return empty
    }
    const formattedSimpleId = this.formatId(simpleId)
    if (simpleId != null && simpleId !== '' && !formattedSimpleId) {
      return empty
    }
    const needle = options.keyword?.trim().toLowerCase() ?? ''
    let rows: StoredLlmChat[]
    if (formattedSimpleId) {
      rows = await this.listByResource(options.ownerId, formattedSimpleId)
    } else {
      const groups = await Promise.all(
        ownerIdsForQuery(options.ownerId).map((owner) =>
          this.openOwnerChatCollection(chats, owner).toArray(),
        ),
      )
      rows = mergeById(groups, (chat) => chat.id)
    }
    let hits: LlmMessageSearchHit[] | undefined
    if (needle) {
      const scanned = await this.collectSearchHits(options.ownerId, needle)
      const matchingMessageChatIds = new Set(scanned.map((hit) => hit.chatId))
      rows = rows.filter(
        (chat) => chatMatchesKeyword(chat, needle) || matchingMessageChatIds.has(chat.id),
      )
      hits = scanned
    }
    rows.sort(this.compareChatRecency)
    const total = rows.length
    const size = options.pageSize && options.pageSize > 0 ? Math.floor(options.pageSize) : total
    if (size === 0) {
      return { chats: [], total, hits: hits ? [] : undefined }
    }
    const currentPage = options.page && options.page > 0 ? Math.floor(options.page) : 1
    const start = (currentPage - 1) * size
    const page = rows.slice(start, start + size)
    const pageIds = new Set(page.map((chat) => chat.id))
    return {
      chats: page,
      total,
      hits: hits?.filter((hit) => pageIds.has(hit.chatId)),
    }
  }

  getMessage = async (ownerId: string, messageId: string): Promise<StoredLlmMessage | undefined> => {
    const table = this.getMessages()
    const id = this.formatId(messageId)
    if (!table || !id) {
      return undefined
    }
    for (const owner of ownerIdsForQuery(ownerId)) {
      const row = await table.get([owner, id])
      if (row) {
        return row
      }
    }
    return undefined
  }

  putMessage = async (
    ownerId: string,
    message: StoredLlmMessage,
    _from?: StorageOrigin,
  ): Promise<void> => {
    const table = this.getMessages()
    const id = this.formatId(message?.id)
    const chatId = this.formatId(message?.chatId)
    if (!table || !id || !chatId) {
      return
    }
    await table.put({
      ...message,
      ownerId: formatOwnerId(ownerId),
      id,
      chatId,
    })
  }

  deleteMessages = async (
    ownerId: string,
    messageIds: string[],
    _from?: StorageOrigin,
  ): Promise<void> => {
    const table = this.getMessages()
    if (!table || messageIds.length === 0) {
      return
    }
    const owner = formatOwnerId(ownerId)
    const keys = messageIds
      .map((id) => this.formatId(id))
      .filter((id): id is string => !!id)
      .map((id) => [owner, id] as [string, string])
    if (keys.length === 0) {
      return
    }
    await table.bulkDelete(keys)
  }

  listMessagesByOwner = async (ownerId: string): Promise<StoredLlmMessage[]> => {
    const table = this.getMessages()
    if (!table) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table
          .where('[ownerId+chatId]')
          .between([owner, Dexie.minKey], [owner, Dexie.maxKey])
          .toArray(),
      ),
    )
    return mergeById(groups, (item) => item.id)
  }

  listMessages = async (ownerId: string, chatId: string): Promise<StoredLlmMessage[]> => {
    const table = this.getMessages()
    const id = this.formatId(chatId)
    if (!table || !id) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table.where('[ownerId+chatId]').equals([owner, id]).toArray(),
      ),
    )
    return orderChatMessages(mergeById(groups, (item) => item.id))
  }

  countAssistantReplies = async (ownerId: string, chatIds: string[]): Promise<Record<string, number>> => {
    const table = this.getMessages()
    const counts: Record<string, number> = {}
    if (!table || chatIds.length === 0) {
      return counts
    }
    const ids = [...new Set(chatIds.map((chatId) => this.formatId(chatId)).filter(Boolean))] as string[]
    await Promise.all(
      ids.map(async (chatId) => {
        const seen = new Set<string>()
        let total = 0
        for (const owner of ownerIdsForQuery(ownerId)) {
          const rows = await table.where('[ownerId+chatId]').equals([owner, chatId]).toArray()
          for (const row of rows) {
            if (row.role !== 'assistant' || seen.has(row.id)) {
              continue
            }
            seen.add(row.id)
            total += 1
          }
        }
        counts[chatId] = total
      }),
    )
    return counts
  }

  getLastChatId = async (ownerId: string, simpleId: string): Promise<string | undefined> => {
    const table = this.getLastChats()
    const id = this.formatId(simpleId)
    if (!table || !id) {
      return undefined
    }
    for (const owner of ownerIdsForQuery(ownerId)) {
      const row = await table.get([owner, id])
      if (row?.chatId) {
        return row.chatId
      }
    }
    return undefined
  }

  putLastChat = async (ownerId: string, chat: StoredLlmLastChat): Promise<void> => {
    const table = this.getLastChats()
    const simpleId = this.formatId(chat?.simpleId)
    const id = this.formatId(chat?.chatId)
    if (!table || !simpleId || !id) {
      return
    }
    await table.put({
      ...chat,
      ownerId: formatOwnerId(ownerId),
      simpleId,
      chatId: id,
    })
  }

  saveLastChatId = async (ownerId: string, simpleId: string, chatId: string): Promise<void> => {
    await this.putLastChat(ownerId, { simpleId, chatId })
  }

  listLastChats = async (ownerId: string): Promise<StoredLlmLastChat[]> => {
    const table = this.getLastChats()
    if (!table) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table
          .where('[ownerId+simpleId]')
          .between([owner, Dexie.minKey], [owner, Dexie.maxKey])
          .toArray(),
      ),
    )
    return mergeById(groups, (item) => item.simpleId)
  }

  deleteLastChat = async (ownerId: string, simpleId: string): Promise<void> => {
    const table = this.getLastChats()
    const id = this.formatId(simpleId)
    if (!table || !id) {
      return
    }
    await table.delete([formatOwnerId(ownerId), id])
  }

  private replaceResourceLinks = async (
    ownerId: string,
    chatId: string,
    simpleIds: string[],
  ) => {
    const table = this.getResources()
    if (!table) {
      return
    }
    await table.where('[ownerId+chatId]').equals([ownerId, chatId]).delete()
    const uniqueIds = [...new Set(simpleIds.map((id) => this.formatId(id)).filter(Boolean))]
    if (uniqueIds.length === 0) {
      return
    }
    await table.bulkPut(
      uniqueIds.map((simpleId) => ({
        ownerId,
        simpleId: simpleId as string,
        chatId,
      })),
    )
  }

  private collectSearchHits = async (ownerId: string, needle: string) => {
    const table = this.getMessages()
    const hits: LlmMessageSearchHit[] = []
    if (!table || !needle) {
      return hits
    }
    const seen = new Set<string>()
    for (const owner of ownerIdsForQuery(ownerId)) {
      const rows = await table
        .where('[ownerId+chatId]')
        .between([owner, Dexie.minKey], [owner, Dexie.maxKey])
        .toArray()
      for (const row of rows) {
        if (seen.has(row.id)) {
          continue
        }
        seen.add(row.id)
        hits.push(...collectMessageSearchHits(row, needle))
      }
    }
    return hits
  }

  private openOwnerChatCollection = (
    table: Table<ChatRow, [string, string]>,
    ownerId: string,
  ): Collection<ChatRow, [string, string]> => {
    const owner = formatOwnerId(ownerId)
    return table.where('[ownerId+id]').between([owner, Dexie.minKey], [owner, Dexie.maxKey])
  }

  private compareChatRecency = (left: LlmChat, right: LlmChat) => {
    if (left.updatedAt !== right.updatedAt) {
      return right.updatedAt - left.updatedAt
    }
    return (left.id ?? '').localeCompare(right.id ?? '')
  }

  private formatId = (id: string | undefined): string | undefined => {
    if (id == null || id === '' || id === 'undefined') {
      return undefined
    }
    return id
  }
}
