import { EventEmitter, EventNames } from '@foxycape/core/kernal'
import { markMatchesKeyword } from '@/services/mark/Mark'
import type { MarkType } from '@/services/mark/types'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { IMarkStorage, PagingMarks, StoredMark } from '@/storage/IMarkStorage'
import type {
  IExplainStorage,
  StoredExplainMark,
} from '@/storage/IExplainStorage'
import type { ILookupStorage } from '@/storage/ILookupStorage'
import type {
  ITranslateStorage,
  PagingTranslates,
  StoredTranslateMark,
} from '@/storage/ITranslateStorage'
import type {
  ILlmChatStorage,
  PagingLlmChats,
  StoredLlmChat,
  StoredLlmLastChat,
  StoredLlmMessage,
} from '@/storage/ILlmChatStorage'
import { VueResourceStorage } from '@/stores/vue/VueResourceStorage'
import type { Resource } from '@/resource'
import type {
  ISegmentSummaryStorage,
  SegmentSummaryStatusFilter,
  StoredSegmentSummary,
} from '@/storage/ISegmentSummaryStorage'
import type { DataSearchOptions, IStorage } from '@/storage/IStorage'
import type { IFulltextTranslationStorage } from '@/storage/IFulltextTranslationStorage'
import type { IImageSizeStorage } from '@/storage/IImageSizeStorage'
import type { IResourceStorage } from '@/storage/IResourceStorage'
import type { Segment } from '@/ai/summary/types'
import { isProxy, isReactive, reactive, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { TableNames } from '@/storage/TableNames'
import { VueKVStorage } from '@/stores/vue/VueKVStorage'
import { VueLlmChatStorage } from '@/stores/vue/VueLlmChatStorage'
import { VueMarkStorage } from '@/stores/vue/VueMarkStorage'
import { VueReadingProgressStorage } from '@/stores/vue/VueReadingProgressStorage'
import { VueTranslateStorage } from '@/stores/vue/VueTranslateStorage'
import type { IReadingProgressStore, StoredReadingProgress } from '@/storage/IReadingProgressStore'
import { toStorageValue, VueStorage } from '@/stores/VueStorage'
import type { IAccount } from '@/account'
import type { User } from '@/user/types'
import {
  TranslateMarkStyleName,
  TranslateMarkType,
  translateMarkMatchesKeyword,
} from '@/services/translator'

const createAccountStub = (ownerId: string): IAccount =>
  ({
    getUser: async () => ({ id: ownerId }) as User,
    getOwnerId: async () => ownerId,
  }) as IAccount

class MemoryKVStorage implements IKVStorage {
  readonly writes: Array<{ tableName: string; key: string; content: unknown }> = []
  readonly deletes: Array<{ tableName: string; key: string }> = []
  private readonly tables = new Map<string, Map<string, unknown>>()

  private table(name: string) {
    let current = this.tables.get(name)
    if (!current) {
      current = new Map()
      this.tables.set(name, current)
    }
    return current
  }

  async get<T>(tableName: string, key: string) {
    return this.table(tableName).get(key) as T
  }

  async find<T>() {
    return undefined as T
  }

  async filter<T>() {
    return [] as T[]
  }

  async getAll<T>(tableName: string) {
    return new Map(this.table(tableName)) as Map<string, T>
  }

  async set<T>(tableName: string, key: string, content: T) {
    this.writes.push({ tableName, key, content })
    this.table(tableName).set(key, content)
  }

  async count(tableName: string) {
    return this.table(tableName).size
  }

  async delete(tableName: string, key: string) {
    this.deletes.push({ tableName, key })
    this.table(tableName).delete(key)
  }

  async dropTable(tableName: string) {
    this.tables.delete(tableName)
  }

  async getTableNames() {
    return [...this.tables.keys()]
  }
}

class MemoryMarkStorage implements IMarkStorage {
  readonly puts: Array<{ ownerId: string; mark: StoredMark }> = []
  readonly deletes: Array<{ ownerId: string; markId: string }> = []
  private readonly rows = new Map<string, StoredMark>()

  private rowKey = (ownerId: string, markId: string) => `${ownerId}\0${markId}`

  get = async (ownerId: string, markId: string) => this.rows.get(this.rowKey(ownerId, markId))

  put = async (ownerId: string, mark: StoredMark) => {
    this.puts.push({ ownerId, mark })
    this.rows.set(this.rowKey(ownerId, mark.markId), { ...mark, ownerId })
  }

  delete = async (ownerId: string, markId: string) => {
    this.deletes.push({ ownerId, markId })
    this.rows.delete(this.rowKey(ownerId, markId))
  }

  listByOwner = async (ownerId: string) =>
    [...this.rows.values()].filter((item) => item.ownerId === ownerId)

  listByResource = async (ownerId: string, simpleId: string) =>
    [...this.rows.values()].filter((item) => item.ownerId === ownerId && item.simpleId === simpleId)

  listByResourceAndUrl = async (ownerId: string, simpleId: string, url: string) =>
    [...this.rows.values()].filter(
      (item) => item.ownerId === ownerId && item.simpleId === simpleId && item.url === url,
    )

  listByType = async (ownerId: string, type: MarkType) =>
    [...this.rows.values()].filter((item) => item.ownerId === ownerId && item.type === type)

  search = async (
    options: DataSearchOptions,
    simpleId?: string,
    url?: string,
    type?: MarkType,
  ): Promise<PagingMarks> => {
    let rows = [...this.rows.values()].filter((item) => item.ownerId === options.ownerId)
    if (simpleId) {
      rows = rows.filter((item) => item.simpleId === simpleId)
    }
    if (url != null) {
      rows = rows.filter((item) => (item.url ?? '') === url)
    }
    if (type) {
      rows = rows.filter((item) => item.type === type)
    }
    const needle = options.keyword?.trim().toLowerCase()
    if (needle) {
      rows = rows.filter((item) => markMatchesKeyword(item, needle))
    }
    rows.sort((left, right) => {
      const leftTime = left.updatedAt || left.createdAt || 0
      const rightTime = right.updatedAt || right.createdAt || 0
      if (leftTime !== rightTime) {
        return rightTime - leftTime
      }
      return (left.markId ?? '').localeCompare(right.markId ?? '')
    })
    const total = rows.length
    const size = options.pageSize > 0 ? Math.floor(options.pageSize) : 0
    if (size === 0) {
      return { marks: [], total }
    }
    const currentPage = options.page > 0 ? Math.floor(options.page) : 1
    const start = (currentPage - 1) * size
    return { marks: rows.slice(start, start + size), total }
  }
}

class MemoryTranslateStorage implements ITranslateStorage {
  readonly puts: Array<{ ownerId: string; mark: StoredTranslateMark }> = []
  readonly deletes: Array<{ ownerId: string; markId: string }> = []
  private readonly rows = new Map<string, StoredTranslateMark>()

  private rowKey = (ownerId: string, markId: string) => `${ownerId}\0${markId}`

  get = async (ownerId: string, markId: string) => this.rows.get(this.rowKey(ownerId, markId))

  put = async (ownerId: string, mark: StoredTranslateMark) => {
    this.puts.push({ ownerId, mark })
    this.rows.set(this.rowKey(ownerId, mark.markId), { ...mark, ownerId })
  }

  delete = async (ownerId: string, markId: string) => {
    this.deletes.push({ ownerId, markId })
    this.rows.delete(this.rowKey(ownerId, markId))
  }

  listByOwner = async (ownerId: string) =>
    [...this.rows.values()].filter((item) => item.ownerId === ownerId)

  listByResource = async (ownerId: string, simpleId: string) =>
    [...this.rows.values()].filter((item) => item.ownerId === ownerId && item.simpleId === simpleId)

  listByResourceAndUrl = async (ownerId: string, simpleId: string, url: string) =>
    [...this.rows.values()].filter(
      (item) => item.ownerId === ownerId && item.simpleId === simpleId && item.url === url,
    )

  search = async (
    options: DataSearchOptions,
    simpleId?: string,
    url?: string,
  ): Promise<PagingTranslates> => {
    let rows = [...this.rows.values()].filter((item) => item.ownerId === options.ownerId)
    if (simpleId) {
      rows = rows.filter((item) => item.simpleId === simpleId)
    }
    if (url != null) {
      rows = rows.filter((item) => (item.url ?? '') === url)
    }
    const needle = options.keyword?.trim().toLowerCase()
    if (needle) {
      rows = rows.filter((item) => translateMarkMatchesKeyword(item, needle))
    }
    const total = rows.length
    const size = options.pageSize > 0 ? Math.floor(options.pageSize) : 0
    if (size === 0) {
      return { marks: [], total }
    }
    const currentPage = options.page > 0 ? Math.floor(options.page) : 1
    const start = (currentPage - 1) * size
    return { marks: rows.slice(start, start + size), total }
  }
}

class MemoryExplainStorage implements IExplainStorage {
  readonly puts: Array<{ ownerId: string; mark: StoredExplainMark }> = []
  readonly deletes: Array<{ ownerId: string; markId: string }> = []
  private readonly rows = new Map<string, StoredExplainMark>()

  private rowKey = (ownerId: string, markId: string) => `${ownerId}\0${markId}`

  get = async (ownerId: string, markId: string) => this.rows.get(this.rowKey(ownerId, markId))

  put = async (ownerId: string, mark: StoredExplainMark) => {
    this.puts.push({ ownerId, mark })
    this.rows.set(this.rowKey(ownerId, mark.markId), { ...mark, ownerId })
  }

  delete = async (ownerId: string, markId: string) => {
    this.deletes.push({ ownerId, markId })
    this.rows.delete(this.rowKey(ownerId, markId))
  }

  listByOwner = async (ownerId: string) =>
    [...this.rows.values()].filter((item) => item.ownerId === ownerId)

  listByResource = async (ownerId: string, simpleId: string) =>
    [...this.rows.values()].filter((item) => item.ownerId === ownerId && item.simpleId === simpleId)
}

class MemoryLlmChatStorage implements ILlmChatStorage {
  private readonly chats = new Map<string, StoredLlmChat>()
  private readonly messages = new Map<string, StoredLlmMessage>()
  private readonly lastChats = new Map<string, string>()

  private chatKey = (ownerId: string, chatId: string) => `${ownerId}\0${chatId}`
  private messageKey = (ownerId: string, messageId: string) => `${ownerId}\0${messageId}`
  private lastKey = (ownerId: string, resourceId: string) => `${ownerId}\0${resourceId}`

  getChat = async (ownerId: string, chatId: string) => this.chats.get(this.chatKey(ownerId, chatId))

  putChat = async (ownerId: string, chat: StoredLlmChat) => {
    this.chats.set(this.chatKey(ownerId, chat.id), { ...chat, ownerId })
  }

  deleteChat = async (ownerId: string, chatId: string) => {
    this.chats.delete(this.chatKey(ownerId, chatId))
  }

  listByOwner = async (ownerId: string) =>
    [...this.chats.values()].filter((item) => item.ownerId === ownerId)

  listByResource = async (ownerId: string, resourceId: string) =>
    [...this.chats.values()].filter(
      (item) =>
        item.ownerId === ownerId &&
        item.scope.simpleIds.includes(resourceId),
    )

  search = async (options: DataSearchOptions, resourceId?: string): Promise<PagingLlmChats> => {
    let rows = [...this.chats.values()].filter((item) => item.ownerId === options.ownerId)
    if (resourceId) {
      rows = rows.filter(
        (item) =>
          item.scope.simpleIds.includes(resourceId),
      )
    }
    return { chats: rows, total: rows.length }
  }

  getMessage = async (ownerId: string, messageId: string) =>
    this.messages.get(this.messageKey(ownerId, messageId))

  putMessage = async (ownerId: string, message: StoredLlmMessage) => {
    this.messages.set(this.messageKey(ownerId, message.id), { ...message, ownerId })
  }

  deleteMessages = async (ownerId: string, messageIds: string[]) => {
    for (const messageId of messageIds) {
      this.messages.delete(this.messageKey(ownerId, messageId))
    }
  }

  listMessages = async (ownerId: string, chatId: string) =>
    [...this.messages.values()].filter((item) => item.ownerId === ownerId && item.chatId === chatId)

  listMessagesByOwner = async (ownerId: string) =>
    [...this.messages.values()].filter((item) => item.ownerId === ownerId)

  countAssistantReplies = async (ownerId: string, chatIds: string[]) => {
    const counts: Record<string, number> = {}
    const wanted = new Set(chatIds)
    for (const message of await this.listMessagesByOwner(ownerId)) {
      if (message.role !== 'assistant' || !wanted.has(message.chatId)) {
        continue
      }
      counts[message.chatId] = (counts[message.chatId] ?? 0) + 1
    }
    return counts
  }

  getLastChatId = async (ownerId: string, resourceId: string) =>
    this.lastChats.get(this.lastKey(ownerId, resourceId))

  putLastChat = async (ownerId: string, chat: StoredLlmLastChat) => {
    this.lastChats.set(this.lastKey(ownerId, chat.simpleId), chat.chatId)
  }

  saveLastChatId = async (ownerId: string, resourceId: string, chatId: string) => {
    this.lastChats.set(this.lastKey(ownerId, resourceId), chatId)
  }

  listLastChats = async (ownerId: string): Promise<StoredLlmLastChat[]> =>
    [...this.lastChats.entries()]
      .filter(([key]) => key.startsWith(`${ownerId}\0`))
      .map(([key, chatId]) => ({
        ownerId,
        simpleId: key.slice(ownerId.length + 1),
        chatId,
      }))

  deleteLastChat = async (ownerId: string, resourceId: string) => {
    this.lastChats.delete(this.lastKey(ownerId, resourceId))
  }
}

class MemorySegmentSummaryStorage implements ISegmentSummaryStorage {
  private readonly rows = new Map<string, StoredSegmentSummary>()

  private rowKey = (ownerId: string, simpleId: string, segmentId: string) =>
    `${ownerId}\0${simpleId}\0${segmentId}`

  get = async (ownerId: string, simpleId: string, segmentId: string) =>
    this.rows.get(this.rowKey(ownerId, simpleId, segmentId))

  put = async (ownerId: string, segment: Segment) => {
    if (!segment.simpleId || !segment.id) {
      return
    }
    this.rows.set(this.rowKey(ownerId, segment.simpleId, segment.id), {
      ...segment,
      ownerId,
      simpleId: segment.simpleId,
      segmentId: segment.id,
      isFinished: segment.isFinished === true,
      isError: segment.isError === true,
    })
  }

  listByOwner = async (ownerId: string) =>
    [...this.rows.values()].filter((item) => item.ownerId === ownerId)

  listByResource = async (ownerId: string, simpleId: string) =>
    [...this.rows.values()]
      .filter((item) => item.ownerId === ownerId && item.simpleId === simpleId)
      .sort((left, right) => (left.sequence ?? 0) - (right.sequence ?? 0))

  listByStatus = async (
    ownerId: string,
    simpleId: string,
    status: SegmentSummaryStatusFilter,
  ) => {
    let rows = await this.listByResource(ownerId, simpleId)
    if (status.isFinished != null) {
      rows = rows.filter((item) => item.isFinished === status.isFinished)
    }
    if (status.isError != null) {
      rows = rows.filter((item) => item.isError === status.isError)
    }
    return rows
  }

  delete = async (ownerId: string, simpleId: string, segmentId: string) => {
    this.rows.delete(this.rowKey(ownerId, simpleId, segmentId))
  }

  deleteByResource = async (ownerId: string, simpleId: string) => {
    for (const [key, item] of this.rows) {
      if (item.ownerId === ownerId && item.simpleId === simpleId) {
        this.rows.delete(key)
      }
    }
  }
}

class MemoryStorage implements IStorage {
  readonly kv = new MemoryKVStorage()
  readonly mark = new MemoryMarkStorage()
  readonly translate = new MemoryTranslateStorage()
  readonly explain = new MemoryExplainStorage()
  readonly lookup = new MemoryExplainStorage() as unknown as ILookupStorage
  readonly llmChat = new MemoryLlmChatStorage()
  readonly segmentSummary = new MemorySegmentSummaryStorage()
  readonly fulltextTranslation = {
    get: async () => undefined,
    put: async () => undefined,
    delete: async () => undefined,
    listByOwner: async () => [],
    listByResource: async () => [],
    listByResourceAndUrl: async () => [],
    listByResourceAndLanguage: async () => [],
    listByResourceAndType: async () => [],
    listByResourceAndContentType: async () => [],
  } as IFulltextTranslationStorage
  readonly resource = {
    add: async () => ({}),
    get: async () => undefined,
    getBySimpleId: async () => undefined,
    getByResourceId: async () => undefined,
    list: async () => [],
    update: async () => undefined,
    delete: async () => undefined,
  } as unknown as IResourceStorage
  readonly imageSize = {
    get: async () => undefined,
    put: async () => undefined,
    delete: async () => undefined,
    listBySimpleId: async () => [],
    deleteBySimpleId: async () => undefined,
  } as unknown as IImageSizeStorage
  readonly cover = {
    get: async () => undefined,
    put: async () => undefined,
    delete: async () => undefined,
  }
  readonly readingProgress = {
    get: async () => undefined,
    save: async () => undefined,
    delete: async () => undefined,
    listByOwner: async () => [],
  }
  readonly folder = {
    add: async () => ({ id: '', parentId: null, name: '', sortOrder: 0 }),
    get: async () => undefined,
    list: async () => [],
    listByParent: async () => [],
    update: async () => undefined,
    delete: async () => undefined,
  }
  readonly deletedItem = {
    add: async () => undefined,
    remove: async () => undefined,
    listKeys: async () => [],
    listTableNames: async () => [],
  }
  readonly externalOpenOffer = {
    get: async () => undefined,
    save: async () => undefined,
  }
  readonly readingBackground = {
    get: async () => undefined,
    save: async () => undefined,
    delete: async () => undefined,
    listByOwner: async () => [],
  }
  readonly bookGlossary = {
    get: async () => undefined,
    save: async () => undefined,
    delete: async () => undefined,
    deleteByResource: async () => undefined,
    listByOwner: async () => [],
    listByResource: async () => [],
  }
  readonly deviceSignKey = {
    get: async () => undefined,
    put: async () => undefined,
  }
  disposed = false

  get dbName() {
    return 'memory'
  }

  dispose = async () => {
    this.disposed = true
  }
}

const createMark = (overrides: Partial<StoredMark> = {}): StoredMark => ({
  markId: 'm1',
  simpleId: 'book-1',
  type: 'drawline',
  text: 'hello',
  styleName: 'mark_pen',
  contentRange: {
    kind: 'reflowable',
    start: { tagName: 'p', tagIndex: 0, textOffset: 0 },
    end: { tagName: 'p', tagIndex: 0, textOffset: 4 },
  },
  url: 'ch.xhtml',
  createdAt: Date.parse('2026-01-01T00:00:00.000Z'),
  updatedAt: Date.parse('2026-01-01T00:00:00.000Z'),
  ...overrides,
})

const createTranslateMark = (overrides: Partial<StoredTranslateMark> = {}): StoredTranslateMark => ({
  markId: 'tm1',
  simpleId: 'book-1',
  type: TranslateMarkType,
  text: 'hello',
  styleName: TranslateMarkStyleName,
  contentRange: {
    kind: 'reflowable',
    start: { tagName: 'p', tagIndex: 0, textOffset: 0 },
    end: { tagName: 'p', tagIndex: 0, textOffset: 4 },
  },
  url: 'ch.xhtml',
  results: [],
  createdAt: Date.parse('2026-01-01T00:00:00.000Z'),
  updatedAt: Date.parse('2026-01-01T00:00:00.000Z'),
  ...overrides,
})

describe('toStorageValue', () => {
  it('unwraps reactive objects and nested proxies into cloneable plain data', () => {
    const mark = reactive({
      markId: 'm1',
      text: 'hello',
      contentRange: {
        kind: 'reflowable',
        start: { tagName: 'P', tagIndex: 0, textOffset: 1 },
        end: { tagName: 'P', tagIndex: 0, textOffset: 5 },
      },
    })
    const stored = toStorageValue(mark)

    expect(isReactive(stored)).toBe(false)
    expect(isProxy(stored)).toBe(false)
    expect(isProxy(stored.contentRange)).toBe(false)
    expect(stored).toEqual({
      markId: 'm1',
      text: 'hello',
      contentRange: {
        kind: 'reflowable',
        start: { tagName: 'P', tagIndex: 0, textOffset: 1 },
        end: { tagName: 'P', tagIndex: 0, textOffset: 5 },
      },
    })
    expect(() => structuredClone(stored)).not.toThrow()
  })

  it('unwraps ref values and keeps ArrayBuffer', () => {
    const cover = new ArrayBuffer(8)
    const payload = ref({ title: 'sample', cover })
    const stored = toStorageValue(payload)

    expect(stored.title).toBe('sample')
    expect(stored.cover).toBe(cover)
    expect(() => structuredClone(stored)).not.toThrow()
  })
})

describe('VueKVStorage', () => {
  it('persists a cloneable snapshot instead of the Vue proxy', async () => {
    const inner = new MemoryKVStorage()
    const storage = new VueKVStorage(inner)
    const colors = reactive(['#ff0000', '#00ff00'])

    await storage.set('mark-colors', 'mark_pen', colors)

    const written = inner.writes[0]?.content as string[]
    expect(isReactive(written)).toBe(false)
    expect(written).toEqual(['#ff0000', '#00ff00'])
    expect(() => structuredClone(written)).not.toThrow()
    expect(await storage.get('mark-colors', 'mark_pen')).toEqual(['#ff0000', '#00ff00'])
  })

  it('stamps local objects with serverTime / ownerId and emits table change', async () => {
    const inner = new MemoryKVStorage()
    const events = new EventEmitter()
    const onChange = vi.fn()
    events.on(EventNames.TableDataChange, onChange)
    const storage = new VueKVStorage(inner, {
      events,
      owner: createAccountStub('user-7'),
    })
    const mark = reactive({ markId: 'm1', text: 'hello' })

    await storage.set('mark-abc', 'm1', mark)

    const written = inner.writes[0]?.content as { markId: string; serverTime: null; ownerId: string }
    expect(written).toMatchObject({
      markId: 'm1',
      text: 'hello',
      serverTime: null,
      ownerId: 'user-7',
    })
    expect(inner.deletes).toContainEqual({
      tableName: TableNames.SyncingDatasTableName,
      key: 'mark-abc-m1',
    })
    expect(onChange).toHaveBeenCalledWith(
      'mark-abc',
      'set',
      { key: 'm1', content: mark },
      undefined,
    )
  })

  it('does not stamp server writes or primitive values', async () => {
    const inner = new MemoryKVStorage()
    const events = new EventEmitter()
    const onChange = vi.fn()
    events.on(EventNames.TableDataChange, onChange)
    const storage = new VueKVStorage(inner, {
      events,
      owner: createAccountStub('user-7'),
    })

    await storage.set('mark-abc', 'm1', { markId: 'm1' }, 'server')
    await storage.set('mark-colors', 'mark_pen', '#ff0000')

    expect(inner.writes[0]?.content).toEqual({ markId: 'm1' })
    expect(inner.writes[1]?.content).toBe('#ff0000')
    expect(inner.deletes).toHaveLength(0)
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange).toHaveBeenNthCalledWith(
      1,
      'mark-abc',
      'set',
      { key: 'm1', content: { markId: 'm1' } },
      'server',
    )
  })

  it('emits delete events and includes resource payload', async () => {
    const inner = new MemoryKVStorage()
    const events = new EventEmitter()
    const onChange = vi.fn()
    events.on(EventNames.TableDataChange, onChange)
    const storage = new VueKVStorage(inner, { events })
    const resource = { id: 'r1', size: 12 }
    await inner.set(TableNames.ResourceTableName, 'r1', resource)

    await storage.delete(TableNames.ResourceTableName, 'r1', 'local')

    expect(onChange).toHaveBeenCalledWith(
      TableNames.ResourceTableName,
      'delete',
      { key: 'r1', resource },
      'local',
    )
  })

  it('does not emit delete when the row is missing', async () => {
    const inner = new MemoryKVStorage()
    const events = new EventEmitter()
    const onChange = vi.fn()
    events.on(EventNames.TableDataChange, onChange)
    const storage = new VueKVStorage(inner, { events })

    await storage.delete(TableNames.ResourceQuestionsTableName, 'book-1', 'local')

    expect(inner.deletes).toContainEqual({
      tableName: TableNames.ResourceQuestionsTableName,
      key: 'book-1',
    })
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('VueReadingProgressStorage', () => {
  const createProgress = () => {
    const rows = new Map<string, StoredReadingProgress>()
    const storage = {
      get: async (ownerId: string, simpleId: string) => rows.get(`${ownerId}\0${simpleId}`),
      save: async (ownerId: string, simpleId: string, progress: StoredReadingProgress) => {
        rows.set(`${ownerId}\0${simpleId}`, { ...progress, simpleId })
      },
      delete: async (ownerId: string, simpleId: string) => {
        rows.delete(`${ownerId}\0${simpleId}`)
      },
      listByOwner: async () => [],
    } satisfies IReadingProgressStore
    return { rows, storage }
  }

  it('does not emit delete when progress is missing', async () => {
    const { storage: inner } = createProgress()
    const events = new EventEmitter()
    const onChange = vi.fn()
    events.on(EventNames.TableDataChange, onChange)
    const storage = new VueReadingProgressStorage(inner, new MemoryKVStorage(), { events })

    await storage.delete('user-1', 'book-1', 'local')

    expect(onChange).not.toHaveBeenCalled()
  })

  it('emits delete when progress exists', async () => {
    const { storage: inner } = createProgress()
    await inner.save('user-1', 'book-1', { simpleId: 'book-1' } as StoredReadingProgress)
    const events = new EventEmitter()
    const onChange = vi.fn()
    events.on(EventNames.TableDataChange, onChange)
    const storage = new VueReadingProgressStorage(inner, new MemoryKVStorage(), { events })

    await storage.delete('user-1', 'book-1', 'local')

    expect(onChange).toHaveBeenCalledWith(
      TableNames.ReadingProgressTableName,
      'delete',
      { key: 'book-1' },
      'local',
    )
  })
})

describe('VueLlmChatStorage deleteLastChat', () => {
  it('does not emit delete when there is no last chat', async () => {
    const inner = new MemoryLlmChatStorage()
    const events = new EventEmitter()
    const onChange = vi.fn()
    events.on(EventNames.TableDataChange, onChange)
    const storage = new VueLlmChatStorage(inner, new MemoryKVStorage(), { events })

    await storage.deleteLastChat('user-1', 'book-1', 'local')

    expect(onChange).not.toHaveBeenCalled()
  })

  it('emits delete when a last chat exists', async () => {
    const inner = new MemoryLlmChatStorage()
    await inner.putLastChat('user-1', { simpleId: 'book-1', chatId: 'chat-1' })
    const events = new EventEmitter()
    const onChange = vi.fn()
    events.on(EventNames.TableDataChange, onChange)
    const storage = new VueLlmChatStorage(inner, new MemoryKVStorage(), { events })

    await storage.deleteLastChat('user-1', 'book-1', 'local')

    expect(onChange).toHaveBeenCalledWith(
      TableNames.LlmLastChatsTableName,
      'delete',
      { key: 'book-1' },
      'local',
    )
  })
})

describe('VueMarkStorage', () => {
  it('unwraps proxies, stamps local meta, and emits table change', async () => {
    const kv = new MemoryKVStorage()
    const inner = new MemoryMarkStorage()
    const events = new EventEmitter()
    const onChange = vi.fn()
    events.on(EventNames.TableDataChange, onChange)
    const storage = new VueMarkStorage(inner, kv, {
      events,
      owner: createAccountStub('user-7'),
    })
    const mark = reactive(createMark())

    await storage.put('', mark)

    const written = inner.puts[0]
    expect(written?.ownerId).toBe('user-7')
    expect(isReactive(written?.mark)).toBe(false)
    expect(written?.mark).toMatchObject({
      markId: 'm1',
      text: 'hello',
      serverTime: null,
      ownerId: 'user-7',
    })
    expect(kv.deletes).toContainEqual({
      tableName: TableNames.SyncingDatasTableName,
      key: `${TableNames.MarksTableName}-m1`,
    })
    expect(onChange).toHaveBeenCalledWith(
      TableNames.MarksTableName,
      'set',
      { key: 'm1', content: mark },
      undefined,
    )
  })

  it('does not stamp server writes', async () => {
    const kv = new MemoryKVStorage()
    const inner = new MemoryMarkStorage()
    const storage = new VueMarkStorage(inner, kv, {
      owner: createAccountStub('user-7'),
    })
    const mark = createMark({ serverTime: '2026-08-26T00:00:00.000Z', ownerId: 'server-user' })

    await storage.put('server-user', mark, 'server')

    expect(inner.puts[0]?.ownerId).toBe('server-user')
    expect(inner.puts[0]?.mark.serverTime).toBe('2026-08-26T00:00:00.000Z')
    expect(kv.deletes).toHaveLength(0)
  })

  it('emits delete events', async () => {
    const kv = new MemoryKVStorage()
    const inner = new MemoryMarkStorage()
    const events = new EventEmitter()
    const onChange = vi.fn()
    events.on(EventNames.TableDataChange, onChange)
    const storage = new VueMarkStorage(inner, kv, { events })
    await inner.put('user-7', createMark({ markId: 'm1' }))

    await storage.delete('user-7', 'm1', 'local')

    expect(inner.deletes).toContainEqual({ ownerId: 'user-7', markId: 'm1' })
    expect(onChange).toHaveBeenCalledWith(
      TableNames.MarksTableName,
      'delete',
      { key: 'm1' },
      'local',
    )
  })
})

describe('VueTranslateStorage', () => {
  it('unwraps proxies, stamps local meta, and emits table change', async () => {
    const kv = new MemoryKVStorage()
    const inner = new MemoryTranslateStorage()
    const events = new EventEmitter()
    const onChange = vi.fn()
    events.on(EventNames.TableDataChange, onChange)
    const storage = new VueTranslateStorage(inner, kv, {
      events,
      owner: createAccountStub('user-7'),
    })
    const mark = reactive(createTranslateMark())

    await storage.put('', mark)

    const written = inner.puts[0]
    expect(written?.ownerId).toBe('user-7')
    expect(isReactive(written?.mark)).toBe(false)
    expect(written?.mark).toMatchObject({
      markId: 'tm1',
      text: 'hello',
      serverTime: null,
      ownerId: 'user-7',
    })
    expect(kv.deletes).toContainEqual({
      tableName: TableNames.SyncingDatasTableName,
      key: `${TableNames.TranslatesTableName}-tm1`,
    })
    expect(onChange).toHaveBeenCalledWith(
      TableNames.TranslatesTableName,
      'set',
      { key: 'tm1', content: mark },
      undefined,
    )
  })
})

describe('VueResourceStorage', () => {
  it('stamps local adds and emits table change without a storage origin', async () => {
    const kv = new MemoryKVStorage()
    const added: Resource[] = []
    const inner = {
      add: async (_ownerId: string, resource: Resource) => {
        added.push(resource)
        return { ...resource, id: 3 }
      },
      get: async () => undefined,
      getBySimpleId: async () => undefined,
      getByResourceId: async () => undefined,
      list: async () => [],
      update: async () => undefined,
      delete: async () => undefined,
    } as IResourceStorage
    const events = new EventEmitter()
    const onChange = vi.fn()
    events.on(EventNames.TableDataChange, onChange)
    const storage = new VueResourceStorage(inner, kv, {
      events,
      owner: createAccountStub('user-7'),
    })

    const saved = await storage.add('user-7', {
      simpleId: 'book-1',
      resourceId: 'sha-book-1',
      title: 'Foxy',
      serverTime: '2026-01-01T00:00:00.000Z',
    })

    expect(saved.id).toBe(3)
    expect(added[0]).toMatchObject({
      simpleId: 'book-1',
      resourceId: 'sha-book-1',
      serverTime: null,
      ownerId: 'user-7',
    })
    expect(onChange).toHaveBeenCalledWith(
      TableNames.ResourceTableName,
      'set',
      expect.objectContaining({ key: 'book-1' }),
      undefined,
    )
  })

  it('does not stamp server adds and emits table change with from server', async () => {
    const kv = new MemoryKVStorage()
    const added: Resource[] = []
    const inner = {
      add: async (_ownerId: string, resource: Resource) => {
        added.push(resource)
        return { ...resource, id: 8 }
      },
      get: async () => undefined,
      getBySimpleId: async () => undefined,
      getByResourceId: async () => undefined,
      list: async () => [],
      update: async () => undefined,
      delete: async () => undefined,
    } as IResourceStorage
    const events = new EventEmitter()
    const onChange = vi.fn()
    events.on(EventNames.TableDataChange, onChange)
    const storage = new VueResourceStorage(inner, kv, {
      events,
      owner: createAccountStub('user-7'),
    })

    await storage.add(
      'user-7',
      {
        simpleId: 'book-2',
        resourceId: 'sha-book-2',
        title: 'Keep',
        serverTime: '2026-02-01T00:00:00.000Z',
        ownerId: 'user-7',
      },
      'server',
    )

    expect(added[0]).toMatchObject({
      simpleId: 'book-2',
      resourceId: 'sha-book-2',
      serverTime: '2026-02-01T00:00:00.000Z',
      ownerId: 'user-7',
    })
    expect(kv.deletes).toHaveLength(0)
    expect(onChange).toHaveBeenCalledWith(
      TableNames.ResourceTableName,
      'set',
      expect.objectContaining({ key: 'book-2' }),
      'server',
    )
  })

  it('stamps local writes with serverTime null and clears syncing-datas', async () => {
    const kv = new MemoryKVStorage()
    const updates: Resource[] = []
    const inner = {
      add: async (_ownerId: string, resource: Resource) => resource,
      get: async () => undefined,
      getBySimpleId: async () => undefined,
      getByResourceId: async () => undefined,
      list: async () => [],
      update: async (_ownerId: string, resource: Resource) => {
        updates.push(resource)
      },
      delete: async () => undefined,
    } as IResourceStorage
    const events = new EventEmitter()
    const onChange = vi.fn()
    events.on(EventNames.TableDataChange, onChange)
    const storage = new VueResourceStorage(inner, kv, {
      events,
      owner: createAccountStub('user-7'),
    })

    await storage.update('user-7', {
      id: 12,
      simpleId: 'book-1',
      resourceId: 'sha-book-1',
      title: 'Foxy',
      serverTime: '2026-01-01T00:00:00.000Z',
    })

    expect(updates[0]).toMatchObject({
      id: 12,
      simpleId: 'book-1',
      resourceId: 'sha-book-1',
      serverTime: null,
      ownerId: 'user-7',
    })
    expect(kv.deletes).toContainEqual({
      tableName: TableNames.SyncingDatasTableName,
      key: 'resources-book-1',
    })
    expect(onChange).toHaveBeenCalledWith(
      TableNames.ResourceTableName,
      'set',
      expect.objectContaining({ key: 'book-1' }),
      undefined,
    )
  })
})

describe('VueStorage', () => {
  it('composes VueKVStorage, VueMarkStorage and VueTranslateStorage and forwards lifecycle', async () => {
    const inner = new MemoryStorage()
    const storage = new VueStorage(inner, {
      owner: createAccountStub('user-7'),
    })

    expect(storage.dbName).toBe('memory')
    await storage.kv.set('books', 'id-1', { title: 'Foxy' })
    expect(inner.kv.writes[0]).toMatchObject({ tableName: 'books', key: 'id-1' })

    await storage.mark.put('', createMark())
    expect(inner.mark.puts[0]?.ownerId).toBe('user-7')

    await storage.translate.put('', createTranslateMark())
    expect(inner.translate.puts[0]?.ownerId).toBe('user-7')

    await storage.dispose()
    expect(inner.disposed).toBe(true)
  })
})
