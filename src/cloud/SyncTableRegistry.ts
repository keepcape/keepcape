import type { IAccount } from '@/account'
import type { IStorage, StorageOrigin } from '@/storage/IStorage'
import { TableNames } from '@/stores/TableNames'
import type { Resource } from '@/bookshelf/types'
import type { StoredMark } from '@/storage/IMarkStorage'
import type { StoredTranslateMark } from '@/storage/ITranslateStorage'
import type { StoredExplainMark } from '@/storage/IExplainStorage'
import type { StoredLookupMark } from '@/storage/ILookupStorage'
import type { StoredFulltextTranslation } from '@/storage/IFulltextTranslationStorage'
import type { StoredLlmChat, StoredLlmLastChat, StoredLlmMessage } from '@/storage/ILlmChatStorage'
import type { StoredSegmentSummary } from '@/storage/ISegmentSummaryStorage'
import type { BookshelfFolder } from '@/bookshelf/types'
import type { ResourceSettings } from '@/storage/resourceSettings'
import type { StoredReadingProgress } from '@/storage/IReadingProgressStore'
import type { StoredReadingBackground } from '@/storage/IReadingBackgroundStorage'
import type { StoredBookGlossary } from '@/storage/IBookGlossaryStorage'
import { glossaryStorageKey, parseGlossarySyncKey } from '@/fulltext-translate/glossary'
import { resourceLocalKey } from './resourceSyncKey'
import { parseSegmentSummarySyncKey, segmentSummarySyncKey } from './segmentSummarySyncKey'

export { parseGlossarySyncKey }

export type ISyncTable = {
  name: string
  list: (ownerId: string) => Promise<Map<string, unknown>>
  get: (ownerId: string, key: string) => Promise<unknown>
  set: (ownerId: string, key: string, value: unknown, from?: StorageOrigin) => Promise<void>
  delete: (ownerId: string, key: string, from?: StorageOrigin) => Promise<void>
}

const toMap = <T>(items: T[], keyOf: (item: T) => string) => {
  const map = new Map<string, unknown>()
  for (const item of items) {
    const key = keyOf(item)
    if (key) {
      map.set(key, item)
    }
  }
  return map
}

const kvTable = (storage: IStorage, name: string): ISyncTable => ({
  name,
  list: async () => storage.kv.getAll(name),
  get: async (_ownerId, key) => storage.kv.get(name, key),
  set: async (_ownerId, key, value, from) => {
    await storage.kv.set(name, key, value, from)
  },
  delete: async (_ownerId, key, from) => {
    await storage.kv.delete(name, key, from)
  },
})

export class SyncTableRegistry {
  private readonly tables = new Map<string, ISyncTable>()

  constructor(
    private readonly storage: IStorage,
    private readonly account: IAccount,
  ) {
    this.register({
      name: TableNames.ReadingProgressTableName,
      list: async (ownerId) =>
        toMap(
          await storage.readingProgress.listByOwner(ownerId),
          (item: StoredReadingProgress) => item.simpleId,
        ),
      get: async (ownerId, key) => storage.readingProgress.get(ownerId, key),
      set: async (ownerId, key, value, from) => {
        await storage.readingProgress.save(ownerId, key, value as StoredReadingProgress, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.readingProgress.delete(ownerId, key, from)
      },
    })
    this.register(kvTable(storage, TableNames.TranslateHintsTableName))
    this.register(kvTable(storage, TableNames.ResourceQuestionsTableName))
    this.register({
      name: TableNames.ReadingContextsTableName,
      list: async (ownerId) =>
        toMap(
          await storage.readingBackground.listByOwner(ownerId),
          (item: StoredReadingBackground) => item.simpleId,
        ),
      get: async (ownerId, key) => storage.readingBackground.get(ownerId, key),
      set: async (ownerId, key, value, from) => {
        const row = value as StoredReadingBackground
        await storage.readingBackground.save(ownerId, { ...row, simpleId: row.simpleId || key }, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.readingBackground.delete(ownerId, key, from)
      },
    })
    this.register({
      name: TableNames.BookGlossaryTableName,
      list: async (ownerId) =>
        toMap(
          await storage.bookGlossary.listByOwner(ownerId),
          (item: StoredBookGlossary) => glossaryStorageKey(item.simpleId, item.to),
        ),
      get: async (ownerId, key) => {
        const parsed = parseGlossarySyncKey(key)
        if (!parsed) {
          return undefined
        }
        return storage.bookGlossary.get(ownerId, parsed.simpleId, parsed.to)
      },
      set: async (ownerId, key, value, from) => {
        const parsed = parseGlossarySyncKey(key)
        const glossary = value as StoredBookGlossary
        const simpleId = glossary.simpleId || parsed?.simpleId || ''
        const to = glossary.to || parsed?.to || ''
        if (!simpleId || !to) {
          return
        }
        await storage.bookGlossary.save(ownerId, { ...glossary, simpleId, to }, from)
      },
      delete: async (ownerId, key, from) => {
        const parsed = parseGlossarySyncKey(key)
        if (!parsed) {
          return
        }
        await storage.bookGlossary.delete(ownerId, parsed.simpleId, parsed.to, from)
      },
    })
    this.register({
      name: TableNames.ResourceSettingsTableName,
      list: async () => {
        const all = await storage.kv.getAll<ResourceSettings>(TableNames.ResourceSettingsTableName)
        const map = new Map<string, unknown>()
        for (const [key, value] of all) {
          if (value?.simpleId && key === value.simpleId) {
            map.set(key, value)
          }
        }
        return map
      },
      get: async (_ownerId, key) => storage.kv.get(TableNames.ResourceSettingsTableName, key),
      set: async (_ownerId, key, value, from) => {
        await storage.kv.set(TableNames.ResourceSettingsTableName, key, value, from)
      },
      delete: async (_ownerId, key, from) => {
        await storage.kv.delete(TableNames.ResourceSettingsTableName, key, from)
      },
    })
    this.register({
      name: TableNames.LlmLastChatsTableName,
      list: async (ownerId) =>
        toMap(await storage.llmChat.listLastChats(ownerId), (item: StoredLlmLastChat) => item.simpleId),
      get: async (ownerId, key) => {
        const rows = await storage.llmChat.listLastChats(ownerId)
        return rows.find((item) => item.simpleId === key)
      },
      set: async (ownerId, _key, value, from) => {
        await storage.llmChat.putLastChat(ownerId, value as StoredLlmLastChat, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.llmChat.deleteLastChat(ownerId, key, from)
      },
    })
    this.register({
      name: TableNames.MarksTableName,
      list: async (ownerId) =>
        toMap(await storage.mark.listByOwner(ownerId), (item: StoredMark) => item.markId),
      get: async (ownerId, key) => storage.mark.get(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        await storage.mark.put(ownerId, value as StoredMark, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.mark.delete(ownerId, key, from)
      },
    })
    this.register({
      name: TableNames.TranslatesTableName,
      list: async (ownerId) =>
        toMap(
          await storage.translate.listByOwner(ownerId),
          (item: StoredTranslateMark) => item.markId,
        ),
      get: async (ownerId, key) => storage.translate.get(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        await storage.translate.put(ownerId, value as StoredTranslateMark, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.translate.delete(ownerId, key, from)
      },
    })
    this.register({
      name: TableNames.ExplainsTableName,
      list: async (ownerId) =>
        toMap(await storage.explain.listByOwner(ownerId), (item: StoredExplainMark) => item.markId),
      get: async (ownerId, key) => storage.explain.get(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        await storage.explain.put(ownerId, value as StoredExplainMark, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.explain.delete(ownerId, key, from)
      },
    })
    this.register({
      name: TableNames.LookupsTableName,
      list: async (ownerId) =>
        toMap(await storage.lookup.listByOwner(ownerId), (item: StoredLookupMark) => item.markId),
      get: async (ownerId, key) => storage.lookup.get(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        await storage.lookup.put(ownerId, value as StoredLookupMark, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.lookup.delete(ownerId, key, from)
      },
    })
    this.register({
      name: TableNames.FulltextTranslationsTableName,
      list: async (ownerId) =>
        toMap(
          await storage.fulltextTranslation.listByOwner(ownerId),
          (item: StoredFulltextTranslation) => item.cacheKey,
        ),
      get: async (ownerId, key) => storage.fulltextTranslation.get(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        await storage.fulltextTranslation.put(ownerId, value as StoredFulltextTranslation, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.fulltextTranslation.delete(ownerId, key, from)
      },
    })
    this.register({
      name: TableNames.LlmChatsTableName,
      list: async (ownerId) =>
        toMap(await storage.llmChat.listByOwner(ownerId), (item: StoredLlmChat) => item.id),
      get: async (ownerId, key) => storage.llmChat.getChat(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        await storage.llmChat.putChat(ownerId, value as StoredLlmChat, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.llmChat.deleteChat(ownerId, key, from)
      },
    })
    this.register({
      name: TableNames.LlmMessagesTableName,
      list: async (ownerId) =>
        toMap(await storage.llmChat.listMessagesByOwner(ownerId), (item: StoredLlmMessage) => item.id),
      get: async (ownerId, key) => storage.llmChat.getMessage(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        await storage.llmChat.putMessage(ownerId, value as StoredLlmMessage, from)
      },
      delete: async (ownerId, key, from) => {
        await storage.llmChat.deleteMessages(ownerId, [key], from)
      },
    })
    this.register({
      name: TableNames.SegmentSummariesTableName,
      list: async (ownerId) =>
        toMap(
          await storage.segmentSummary.listByOwner(ownerId),
          (item: StoredSegmentSummary) =>
            segmentSummarySyncKey(item.simpleId, item.segmentId),
        ),
      get: async (ownerId, key) => {
        const parsed = parseSegmentSummarySyncKey(key)
        if (!parsed) {
          return undefined
        }
        return storage.segmentSummary.get(ownerId, parsed.simpleId, parsed.segmentId)
      },
      set: async (ownerId, _key, value, from) => {
        await storage.segmentSummary.put(ownerId, value as StoredSegmentSummary, from)
      },
      delete: async (ownerId, key, from) => {
        const parsed = parseSegmentSummarySyncKey(key)
        if (!parsed) {
          return
        }
        await storage.segmentSummary.delete(ownerId, parsed.simpleId, parsed.segmentId, from)
      },
    })
    this.register({
      name: TableNames.ResourceTableName,
      list: async (ownerId) =>
        toMap(await storage.resource.list(ownerId), (item: Resource) => resourceLocalKey(item) ?? ''),
      get: async (ownerId, key) => this.findResource(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        const resource = value as Resource
        const simpleId = resource.simpleId?.trim() ?? ''
        const existing = simpleId
          ? await storage.resource.getBySimpleId(ownerId, simpleId)
          : undefined
        if (existing) {
          await storage.resource.update(
            ownerId,
            { ...existing, ...resource, id: existing.id, simpleId: existing.simpleId },
            from,
          )
          return
        }
        if (!simpleId) {
          return
        }
        const incoming = { ...resource }
        delete incoming.id
        await storage.resource.add(ownerId, incoming, from)
      },
      delete: async (ownerId, key, from) => {
        const existing = await this.findResource(ownerId, key)
        if (existing?.id != null) {
          await storage.resource.delete(ownerId, existing.id, from)
        }
      },
    })
    this.register({
      name: TableNames.FolderTableName,
      list: async (ownerId) =>
        toMap(await storage.folder.list(ownerId), (item: BookshelfFolder) => item.id),
      get: async (ownerId, key) => storage.folder.get(ownerId, key),
      set: async (ownerId, _key, value, from) => {
        const folder = value as BookshelfFolder
        const existing = folder.id ? await storage.folder.get(ownerId, folder.id) : undefined
        if (existing) {
          await storage.folder.update(ownerId, { ...existing, ...folder }, from)
          return
        }
        await storage.folder.add(ownerId, folder)
      },
      delete: async (ownerId, key, from) => {
        await storage.folder.delete(ownerId, key, from)
      },
    })
  }

  get = (tableName: string) => this.tables.get(tableName.toLowerCase())

  listNames = () => [...this.tables.keys()]

  private register = (table: ISyncTable) => {
    this.tables.set(table.name.toLowerCase(), table)
  }

  private findResource = async (ownerId: string, key: string) => {
    const syncKey = key.trim()
    if (!syncKey) {
      return undefined
    }
    return this.storage.resource.getBySimpleId(ownerId, syncKey)
  }
}
