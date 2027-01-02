import { EventEmitter, EventNames } from '@foxycape/core/kernal'
import { describe, expect, it, vi } from 'vitest'
import type { IAccount } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import { BookSyncResolver } from '@/cloud/BookSyncResolver'
import type { ISynchronizedDataConvert } from '@/cloud/SynchronizedDataConvert'
import { CloudSyncSettingsStore } from '@/cloud/CloudSyncSettingsStore'
import { DeletedDataStorage } from '@/cloud/DeletedDataStorage'
import { DataSynchronizer, extractWaitLimitMs } from '@/data-sync/DataSynchronizer'
import { markExtractPending, settleExtract } from '@/resource/pendingExtract'
import type { IDataSynchronizer } from '@/data-sync/IDataSynchronizer'
import type { ISyncScheduler } from '@/data-sync/ISyncScheduler'
import { createSyncFileStorage } from '@/data-sync/createSyncFileStorage'
import { writeStorageBytes } from '@/data-sync/fileStorageBytes'
import { MemoryFileStorage } from '@/data-sync/MemoryFileStorage'
import { OfficialSyncScheduler } from '@/data-sync/OfficialSyncScheduler'
import { SyncChangeProcessor } from '@/data-sync/SyncChangeProcessor'
import { SyncDataConvert } from '@/data-sync/SyncDataConvert'
import { OfficialFileStorage } from '@/data-sync/sync-source/storage/official/file-storage'
import { GoogleDriveFileStorage } from '@/data-sync/sync-source/storage/google-drive/file-storage'
import { WebdavFileStorage } from '@/data-sync/sync-source/storage/webdav/file-storage'
import { coverPath, filePath, itemPath, sha1Hex } from '@/data-sync/syncPaths'
import type { IFileStorage } from '@/data-sync/sync-source'
import type { SyncSourceId } from '@/data-sync/sync-source/types'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { Resource, ResourceCover } from '@/resource'
import type { IFileVisitor } from '@/fileVisitor'
import { SyncTableRegistry } from '@/data-sync/SyncTableRegistry'
import { createSyncTableDrivers } from '@/data-sync/tables/createSyncTableDrivers'
import { readCoverHash } from '@/storage/coverFiles'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { IStorage } from '@/storage/IStorage'
import type { StoredMark } from '@/storage/IMarkStorage'
import { TableNames } from '@/storage/TableNames'
import type { User } from '@/user/types'
import { MemoryDeletedItemStorage } from './storage/MemoryDeletedItemStorage'

class MemoryKVStorage implements IKVStorage {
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
    this.table(tableName).set(key, content)
  }

  async count(tableName: string) {
    return this.table(tableName).size
  }

  async delete(tableName: string, key: string) {
    this.table(tableName).delete(key)
  }

  async dropTable(tableName: string) {
    this.tables.delete(tableName)
  }

  async getTableNames() {
    return [...this.tables.keys()]
  }
}

const emptyList = async () => []

const createAccount = (): IAccount =>
  ({
    getUser: async () =>
      ({
        id: 'user-1',
        enableCloudDataSync: true,
        accessToken: 'token-1',
      }) as User,
    getOwnerId: async () => 'user-1',
    saveUser: async () => undefined,
    refreshUser: async () => undefined,
    adjustCurrentFileLength: async () => undefined,
  }) as IAccount

const createStorage = (kv: MemoryKVStorage, marks: Map<string, StoredMark>): IStorage =>
  ({
    kv,
    mark: {
      listByOwner: async () => [...marks.values()],
      get: async (_ownerId: string, markId: string) => marks.get(markId),
      put: async (_ownerId: string, mark: StoredMark) => {
        marks.set(mark.markId, mark)
      },
      delete: async (_ownerId: string, markId: string) => {
        marks.delete(markId)
      },
    },
    translate: {
      listByOwner: emptyList,
      get: async () => undefined,
      put: async () => undefined,
      delete: async () => undefined,
    },
    explain: {
      listByOwner: emptyList,
      get: async () => undefined,
      put: async () => undefined,
      delete: async () => undefined,
    },
    lookup: {
      listByOwner: emptyList,
      get: async () => undefined,
      put: async () => undefined,
      delete: async () => undefined,
    },
    llmChat: {
      listByOwner: emptyList,
      listMessagesByOwner: emptyList,
      listLastChats: emptyList,
      getChat: async () => undefined,
      putChat: async () => undefined,
      deleteChat: async () => undefined,
      getMessage: async () => undefined,
      putMessage: async () => undefined,
      deleteMessages: async () => undefined,
      putLastChat: async () => undefined,
      deleteLastChat: async () => undefined,
    },
    segmentSummary: {
      listByOwner: emptyList,
      get: async () => undefined,
      put: async () => undefined,
      delete: async () => undefined,
    },
    fulltextTranslation: {
      listByOwner: emptyList,
      get: async () => undefined,
      put: async () => undefined,
      delete: async () => undefined,
    },
    resource: {
      list: emptyList,
      get: async () => undefined,
      getBySimpleId: async () => undefined,
      getByResourceId: async () => undefined,
      update: async () => undefined,
      add: async (_ownerId: string, resource: unknown) => resource,
      delete: async () => undefined,
    },
    folder: {
      list: emptyList,
      get: async () => undefined,
      add: async () => ({ id: 'f1', parentId: null, name: 'A', sortOrder: 0 }),
      update: async () => undefined,
      delete: async () => undefined,
    },
    cover: {
      get: async () => undefined,
      getHash: async () => undefined,
      put: async () => undefined,
      delete: async () => undefined,
    },
    readingProgress: {
      get: async () => undefined,
      save: async () => undefined,
      delete: async () => undefined,
      listByOwner: emptyList,
    },
    readingBackground: {
      get: async () => undefined,
      save: async () => undefined,
      delete: async () => undefined,
      listByOwner: emptyList,
    },
    bookGlossary: {
      get: async () => undefined,
      save: async () => undefined,
      delete: async () => undefined,
      deleteByResource: async () => undefined,
      listByOwner: emptyList,
      listByResource: emptyList,
    },
    deletedItem: new MemoryDeletedItemStorage(),
  }) as unknown as IStorage

const identityConvert: ISynchronizedDataConvert = {
  localToServerData: async (_tableName, _key, value) => value,
  serverToLocalData: async (tableName, key, value) => ({ tableName, key, value }),
}

const idleScheduler: ISyncScheduler = {
  start: () => undefined,
  stop: () => undefined,
  runNow: async () => undefined,
  onAppForeground: () => undefined,
}

const createMark = (overrides: Partial<StoredMark> = {}): StoredMark =>
  ({
    markId: 'mark-1',
    simpleId: 'book-1',
    ownerId: 'user-1',
    text: 'hello',
    ...overrides,
  }) as StoredMark

const createApiClient = (options: {
  pullDatas?: unknown[]
  serverTime?: string
  posts?: { path: string; body: unknown }[]
  pullFails?: boolean
}): IApiClient => {
  const serverTime = options.serverTime ?? '2026-01-02T00:00:00.000Z'
  return {
    get: async (path: string) => {
      if (path === '/reader/synchronizer/pull') {
        if (options.pullFails) {
          return { success: false }
        }
        return {
          success: true,
          data: {
            datas: options.pullDatas ?? [],
            more: false,
            serverTime,
          },
        }
      }
      return { success: true, data: '' }
    },
    post: async (path: string, body: unknown) => {
      options.posts?.push({ path, body })
      if (path === '/reader/synchronizer/push') {
        return { success: true, data: { serverTime } }
      }
      return { success: true, data: [] }
    },
  } as IApiClient
}

const createHarness = async (options?: {
  pullDatas?: unknown[]
  serverTime?: string
  files?: MemoryFileStorage
  seedMark?: boolean
  createFiles?: (source: SyncSourceId) => IFileStorage
  pullFails?: boolean
  withBooks?: boolean
}) => {
  const kv = new MemoryKVStorage()
  const marks = new Map<string, StoredMark>()
  const files = options?.files ?? new MemoryFileStorage()
  if (options?.seedMark !== false && options?.pullDatas?.some((item) => {
    const row = item as { key?: string; isDeleted?: number }
    return row.key === 'mark-1' && row.isDeleted !== 1
  })) {
    await files.writeText(itemPath(TableNames.MarksTableName, 'mark-1'), JSON.stringify(createMark({
      text: (options?.pullDatas?.[0] as { text?: string } | undefined)?.text ?? 'hello',
    })))
  }
  const storage = createStorage(kv, marks)
  const account = createAccount()
  const settings = new CloudSyncSettingsStore(kv)
  const bookResolver = new BookSyncResolver(storage, account)
  const deletedItems = new MemoryDeletedItemStorage()
  const deletedDataStorage = new DeletedDataStorage({
    deletedItems,
    owner: account,
  })
  const posts: { path: string; body: unknown }[] = []
  const apiClient = createApiClient({
    pullDatas: options?.pullDatas,
    serverTime: options?.serverTime,
    posts,
    pullFails: options?.pullFails,
  })
  const books = new Map<string, Resource>()
  const covers = new Map<string, ResourceCover>()
  const readFile = vi.fn(async (_handle: unknown) => new Blob(['book']))
  const saveFile = vi.fn(async () => 'saved-book')
  if (options?.withBooks) {
    Object.assign(storage, {
      resource: {
        list: async () => [...books.values()].map((book) => ({ ...book })),
        getBySimpleId: async (_ownerId: string, id: string) => books.get(id),
        add: async (_ownerId: string, book: Resource) => {
          const saved = { ...book, id: books.size + 1 }
          books.set(book.simpleId!, saved)
          return saved
        },
        update: async (_ownerId: string, book: Resource) => {
          books.set(book.simpleId!, { ...books.get(book.simpleId!), ...book })
        },
        delete: async (_ownerId: string, id: number) => {
          for (const [key, book] of books) {
            if (book.id === id) books.delete(key)
          }
        },
      },
      cover: {
        get: async (_ownerId: string, id: string) => covers.get(id),
        getHash: async (_ownerId: string, id: string) =>
          readCoverHash(covers.get(id)?.customCover || covers.get(id)?.cover),
        put: async (_ownerId: string, cover: ResourceCover) => {
          covers.set(cover.simpleId, cover)
        },
      },
    })
  }
  const createProcessor = (nextFiles: IFileStorage) =>
    new SyncChangeProcessor({
      apiClient,
      files: nextFiles,
      settings,
      convert: options?.withBooks
        ? new SyncDataConvert({
            files: nextFiles,
            fileVisitor: { readFile, saveFile } as unknown as IFileVisitor,
            storage,
            account,
            bookResolver,
            getScope: () => settings.bookSyncScope,
          })
        : identityConvert,
      bookResolver,
    })
  const processor = createProcessor(files)
  const registry = new SyncTableRegistry(
    createSyncTableDrivers({
      storage,
      bookResolver,
      getScope: () => settings.bookSyncScope,
    }),
  )
  const events = new EventEmitter()
  const synchronizer = new DataSynchronizer({
    events,
    account,
    settings,
    canSync: () => true,
    processor,
    scheduler: idleScheduler,
    registry,
    deletedDataStorage,
    storage,
    bookResolver,
    createFiles: options?.createFiles,
    createProcessor,
  })
  return {
    apiClient,
    books,
    covers,
    readFile,
    saveFile,
    kv,
    marks,
    files,
    storage,
    account,
    settings,
    processor,
    synchronizer,
    deletedDataStorage,
    deletedItems,
    events,
    posts,
  }
}

describe('SyncChangeProcessor', () => {
  it('pulls metadata and reads the body from file storage', async () => {
    const kv = new MemoryKVStorage()
    const account = createAccount()
    const storage = createStorage(kv, new Map())
    const files = new MemoryFileStorage()
    await files.writeText(itemPath(TableNames.MarksTableName, 'mark-1'), JSON.stringify(createMark()))
    const processor = new SyncChangeProcessor({
      apiClient: createApiClient({
        pullDatas: [
          {
            tableName: TableNames.MarksTableName,
            key: 'mark-1',
            updateTime: '2026-01-02T00:00:00.000Z',
            isDeleted: 0,
          },
        ],
      }),
      files,
      settings: new CloudSyncSettingsStore(kv),
      convert: identityConvert,
      bookResolver: new BookSyncResolver(storage, account),
    })

    const records = await processor.pull()

    expect(records).toEqual([
      {
        tableName: TableNames.MarksTableName,
        key: 'mark-1',
        updatedAt: Date.parse('2026-01-02T00:00:00.000Z'),
        deleted: false,
        payload: expect.objectContaining({ markId: 'mark-1', text: 'hello' }),
      },
    ])
  })

  it('reads the same metadata from a second file storage instance', async () => {
    const kv = new MemoryKVStorage()
    const account = createAccount()
    const storage = createStorage(kv, new Map())
    const files = new MemoryFileStorage()
    await files.writeText(itemPath(TableNames.MarksTableName, 'mark-1'), JSON.stringify(createMark({ text: 'drive' })))
    const processor = new SyncChangeProcessor({
      apiClient: createApiClient({
        pullDatas: [
          {
            tableName: TableNames.MarksTableName,
            key: 'mark-1',
            updateTime: '2026-01-02T00:00:00.000Z',
            isDeleted: 0,
          },
        ],
      }),
      files,
      settings: new CloudSyncSettingsStore(kv),
      convert: identityConvert,
      bookResolver: new BookSyncResolver(storage, account),
    })

    const records = await processor.pull()
    expect(records[0]?.payload).toMatchObject({ text: 'drive' })
  })
})

describe('DataSynchronizer', () => {
  it('exposes host methods and does not include revokeOfficialFiles', async () => {
    const harness = await createHarness()
    const synchronizer: IDataSynchronizer = harness.synchronizer

    expect(synchronizer.allowsSyncPlan({})).toBe(true)
    expect(synchronizer.syncTables.length).toBeGreaterThan(0)
    expect(synchronizer.state).toBe('unstart')
    expect('revokeOfficialFiles' in synchronizer).toBe(false)
    await synchronizer.initialize()
    await synchronizer.dispose()
  })

  it('applies pulled records and stamps serverTime', async () => {
    const harness = await createHarness({
      pullDatas: [
        {
          tableName: TableNames.MarksTableName,
          key: 'mark-1',
          updateTime: '2026-01-02T00:00:00.000Z',
          isDeleted: 0,
        },
      ],
    })
    await harness.synchronizer.initialize()
    await harness.synchronizer.synchronize()

    expect(harness.marks.get('mark-1')).toMatchObject({
      markId: 'mark-1',
      text: 'hello',
      ownerId: 'user-1',
      serverTime: '2026-01-02T00:00:00.000Z',
    })
    await harness.synchronizer.dispose()
  })

  it('deletes the local row when the remote record is deleted', async () => {
    const harness = await createHarness({
      pullDatas: [
        {
          tableName: TableNames.MarksTableName,
          key: 'mark-1',
          updateTime: '2026-01-02T00:00:00.000Z',
          isDeleted: 1,
        },
      ],
    })
    harness.marks.set('mark-1', createMark({ serverTime: '2026-01-01T00:00:00.000Z' }))
    await harness.synchronizer.initialize()
    await harness.synchronizer.synchronize()

    expect(harness.marks.has('mark-1')).toBe(false)
    await harness.synchronizer.dispose()
  })

  it('does not revive a live remote row while a local tombstone exists', async () => {
    const files = new MemoryFileStorage()
    await files.writeText(
      itemPath(TableNames.MarksTableName, 'mark-1'),
      JSON.stringify(createMark({ text: 'remote' })),
    )
    const harness = await createHarness({
      files,
      seedMark: false,
      pullDatas: [
        {
          tableName: TableNames.MarksTableName,
          key: 'mark-1',
          updateTime: '2026-01-02T00:00:00.000Z',
          isDeleted: 0,
        },
      ],
    })
    await harness.deletedDataStorage.setItems(TableNames.MarksTableName, ['mark-1'])
    await harness.synchronizer.initialize()
    await harness.synchronizer.synchronize()

    expect(harness.marks.has('mark-1')).toBe(false)
    await harness.synchronizer.dispose()
  })

  it('writes the body to file storage and stamps a dirty local row after push', async () => {
    const harness = await createHarness()
    harness.marks.set('mark-1', createMark({ serverTime: null }))
    await harness.synchronizer.initialize()
    await harness.synchronizer.synchronize()

    expect(harness.marks.get('mark-1')?.serverTime).toBe('2026-01-02T00:00:00.000Z')
    expect(await harness.files.readText(itemPath(TableNames.MarksTableName, 'mark-1'))).toContain('"markId":"mark-1"')
    expect(harness.posts.some((item) => item.path === '/reader/synchronizer/push')).toBe(true)
    expect(harness.posts.some((item) => item.path === '/reader/synchronizer/getputurls')).toBe(false)
    await harness.synchronizer.dispose()
  })

  it('clears a tombstone and deletes the remote json after the delete is pushed', async () => {
    const harness = await createHarness()
    await harness.files.writeText(itemPath(TableNames.MarksTableName, 'mark-1'), JSON.stringify(createMark()))
    await harness.deletedDataStorage.setItems(TableNames.MarksTableName, ['mark-1'])
    await harness.synchronizer.initialize()
    await harness.synchronizer.synchronize()

    expect(await harness.deletedDataStorage.listKeys(TableNames.MarksTableName)).toEqual([])
    expect(await harness.files.hasFile(itemPath(TableNames.MarksTableName, 'mark-1'))).toBe(false)
    const push = harness.posts.find((item) => item.path === '/reader/synchronizer/push')
    expect(push?.body).toMatchObject({
      datas: [{ tableName: TableNames.MarksTableName, key: 'mark-1', isDeleted: 1 }],
    })
    await harness.synchronizer.dispose()
  })

  it('records a local delete as a tombstone, then pulls and pushes', async () => {
    const harness = await createHarness()
    harness.marks.set('mark-1', createMark({ serverTime: '2026-01-01T00:00:00.000Z' }))
    await harness.synchronizer.initialize()
    harness.marks.delete('mark-1')
    harness.events.emit(
      EventNames.TableDataChange,
      TableNames.MarksTableName,
      'delete',
      { key: 'mark-1', serverTime: '2026-01-01T00:00:00.000Z' },
      'local',
    )
    await vi.waitFor(async () => {
      expect(await harness.deletedDataStorage.listKeys(TableNames.MarksTableName)).toEqual(['mark-1'])
    })

    await harness.synchronizer.synchronize()

    expect(await harness.deletedDataStorage.listKeys(TableNames.MarksTableName)).toEqual([])
    const push = harness.posts.find((item) => item.path === '/reader/synchronizer/push')
    expect(push?.body).toMatchObject({
      datas: [{ tableName: TableNames.MarksTableName, key: 'mark-1', isDeleted: 1 }],
    })
    await harness.synchronizer.dispose()
  })
})

describe('OfficialSyncScheduler', () => {
  it('starts the official pull schedule with the current access token', async () => {
    const run = vi.fn(async () => undefined)
    const scheduler = new OfficialSyncScheduler({
      run,
      apiClient: { apiSettings: { endPoint: 'https://example.test' } },
      account: createAccount(),
      isStopped: () => false,
      isSyncing: () => false,
      needsRetry: () => false,
    })
    scheduler.start()
    await vi.waitFor(() => {
      expect(run).toHaveBeenCalled()
    })
    scheduler.stop()
  })
})

describe('createSyncFileStorage', () => {
  it('creates official and drive storage from the source id', () => {
    const httpClient = {} as IHttpClient
    const authorize = async (request: { input: RequestInfo | URL }) => request
    expect(
      createSyncFileStorage({
        source: 'official',
        httpClient,
        apiBaseUrl: 'https://example.test',
        authorizeOfficial: authorize,
        authorizeDrive: () => authorize,
      }),
    ).toBeInstanceOf(OfficialFileStorage)
    expect(
      createSyncFileStorage({
        source: 'google-drive',
        httpClient,
        apiBaseUrl: 'https://example.test',
        authorizeOfficial: authorize,
        authorizeDrive: () => authorize,
      }),
    ).toBeInstanceOf(GoogleDriveFileStorage)
    expect(
      createSyncFileStorage({
        source: 'webdav',
        httpClient,
        apiBaseUrl: 'https://example.test',
        authorizeOfficial: authorize,
        authorizeDrive: () => authorize,
        webdav: {
          baseUrl: 'https://dav.example.test',
          authorize,
        },
      }),
    ).toBeInstanceOf(WebdavFileStorage)
  })
})

describe('DataSynchronizer correctness', () => {
  const markPath = itemPath(TableNames.MarksTableName, 'mark-1')
  const pulledMark = {
    tableName: TableNames.MarksTableName,
    key: 'mark-1',
    updateTime: '2026-01-02T00:00:00.000Z',
    isDeleted: 0,
  }

  it('resets legacy sync state once and uploads local data', async () => {
    const harness = await createHarness({ withBooks: true })
    await harness.settings.setMaxDataUpdateTime('2025-01-01T00:00:00.000Z')
    const get = vi.spyOn(harness.apiClient, 'get')
    harness.marks.set('mark-1', createMark({ serverTime: '2025-01-01T00:00:00.000Z' }))
    harness.books.set('book-1', {
      id: 1,
      simpleId: 'book-1',
      handle: 'local-book',
      remoteResourceId: 'legacy',
      fileSynced: true,
      serverTime: '2025-01-01T00:00:00.000Z',
    })
    await harness.synchronizer.initialize()
    await harness.synchronizer.synchronize()

    expect(get.mock.calls[0][1]).not.toHaveProperty('startTime')
    expect(await harness.files.hasFile(markPath)).toBe(true)
    const book = harness.books.get('book-1')!
    expect(book.remoteResourceId).toBeUndefined()
    expect(book.filePath).toBe(filePath(await sha1Hex(new Blob(['book']))))
    expect(book.fileSynced).toBe(true)

    harness.posts.length = 0
    await harness.synchronizer.synchronize()
    expect(harness.posts).toHaveLength(0)
    expect(harness.readFile).toHaveBeenCalledTimes(1)
  })

  it('keeps the watermark when a body download fails', async () => {
    const harness = await createHarness({ pullDatas: [pulledMark] })
    vi.spyOn(harness.files, 'downloadFile').mockRejectedValueOnce(new Error('500'))
    await harness.synchronizer.initialize()
    await harness.synchronizer.synchronize()
    expect(harness.synchronizer.state).toBe('exception')
    expect(harness.settings.maxDataUpdateTime).toBeUndefined()

    await harness.synchronizer.synchronize()
    expect(harness.marks.has('mark-1')).toBe(true)
    expect(harness.settings.maxDataUpdateTime).toBe('2026-01-02T00:00:00.000Z')
  })

  it('skips missing and corrupt bodies', async () => {
    const files = new MemoryFileStorage()
    await files.writeText(markPath, '{broken')
    const harness = await createHarness({
      files,
      seedMark: false,
      pullDatas: [pulledMark, { ...pulledMark, key: 'mark-2' }],
    })
    expect(await harness.processor.pull()).toEqual([])
    expect(harness.settings.maxDataUpdateTime).toBe('2026-01-02T00:00:00.000Z')
  })

  it('transfers record bodies concurrently', async () => {
    const harness = await createHarness()
    let active = 0
    let peak = 0
    vi.spyOn(harness.files, 'uploadFile').mockImplementation(async () => {
      active += 1
      peak = Math.max(peak, active)
      await new Promise((resolve) => setTimeout(resolve, 1))
      active -= 1
    })
    await harness.processor.push(
      Array.from({ length: 20 }, (_, index) => ({
        tableName: TableNames.MarksTableName,
        key: `m${index}`,
        payload: createMark(),
        updatedAt: 0,
        deleted: false,
      })),
    )
    expect(peak).toBeGreaterThan(1)
    expect(peak).toBeLessThanOrEqual(6)
  })

  it('keeps a tombstone when deleting the remote book fails', async () => {
    const harness = await createHarness({ withBooks: true })
    const stored = filePath('a'.repeat(40))
    const recordPath = itemPath(TableNames.ResourceTableName, 'book-1')
    await harness.files.writeText(stored, 'book')
    await harness.files.writeText(recordPath, JSON.stringify({ simpleId: 'book-1', filePath: stored }))
    await harness.deletedDataStorage.setItems(TableNames.ResourceTableName, ['book-1'])
    vi.spyOn(harness.files, 'deleteFile').mockRejectedValueOnce(new Error('offline'))
    await harness.synchronizer.initialize()
    await harness.synchronizer.synchronize()
    expect(await harness.deletedDataStorage.listKeys(TableNames.ResourceTableName)).toEqual(['book-1'])
    expect(await harness.files.hasFile(recordPath)).toBe(true)

    await harness.synchronizer.synchronize()
    expect(await harness.deletedDataStorage.listKeys(TableNames.ResourceTableName)).toEqual([])
    expect(await harness.files.hasFile(stored)).toBe(false)
  })
})

describe('book sync', () => {
  const recordPath = itemPath(TableNames.ResourceTableName, 'book-1')
  const jpeg = 'data:image/jpeg;base64,/9j/4A=='
  const pulledBook = {
    tableName: TableNames.ResourceTableName,
    key: 'book-1',
    updateTime: '2026-01-02T00:00:00.000Z',
    isDeleted: 0,
  }
  const localBook = (overrides: Partial<Resource> = {}): Resource => ({
    id: 1,
    simpleId: 'book-1',
    handle: 'local-book',
    ...overrides,
  })
  const setup = async (pullDatas?: unknown[]) => {
    const harness = await createHarness({ withBooks: true, pullDatas })
    await harness.synchronizer.initialize()
    const stored = filePath(await sha1Hex(new Blob(['book'])))
    const remote = async () => JSON.parse((await harness.files.readText(recordPath)) ?? 'null')
    return { ...harness, stored, remote }
  }

  it('leaves failed and file-less books unstamped', async () => {
    const harness = await setup()
    harness.books.set('book-1', localBook())
    harness.books.set('book-2', localBook({ id: 2, simpleId: 'book-2', handle: undefined }))
    harness.readFile.mockRejectedValueOnce(new Error('denied'))
    await harness.synchronizer.synchronize()
    expect(harness.books.get('book-1')?.serverTime).toBeFalsy()
    expect(harness.books.get('book-2')?.serverTime).toBeFalsy()
    expect(harness.posts).toHaveLength(0)

    await harness.synchronizer.synchronize()
    expect(harness.books.get('book-1')?.filePath).toBe(harness.stored)
  })

  it('reuses recorded paths without checking remote storage', async () => {
    const harness = await setup()
    harness.covers.set('book-1', { simpleId: 'book-1', cover: jpeg })
    harness.books.set('book-1', localBook())
    await harness.synchronizer.synchronize()
    const { coverPath: cover } = await harness.remote()
    expect(cover).toMatch(/^covers\//)
    expect(harness.books.get('book-1')?.coverPath).toBe(cover)

    const hasFile = vi.spyOn(harness.files, 'hasFile')
    const download = vi.spyOn(harness.files, 'downloadFile')
    const readCover = vi.spyOn(harness.storage.cover, 'get')
    const repush = async (lastReadDate: number) => {
      harness.books.set('book-1', { ...harness.books.get('book-1')!, lastReadDate, serverTime: null })
      await harness.synchronizer.synchronize()
      expect(await harness.remote()).toMatchObject({ filePath: harness.stored, coverPath: cover, lastReadDate })
    }
    await repush(5)
    harness.covers.clear()
    await repush(6)

    expect(harness.readFile).toHaveBeenCalledTimes(1)
    expect(hasFile).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
    expect(readCover).not.toHaveBeenCalled()
  })

  it('uploads a changed cover and records its path', async () => {
    const harness = await setup()
    harness.covers.set('book-1', { simpleId: 'book-1', cover: jpeg })
    harness.books.set('book-1', localBook())
    await harness.synchronizer.synchronize()

    const changed = coverPath(await sha1Hex(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])])))
    harness.covers.set('book-1', { simpleId: 'book-1', cover: jpeg, customCover: 'data:image/jpeg;base64,/9j/2Q==' })
    harness.books.set('book-1', { ...harness.books.get('book-1')!, serverTime: null })
    await harness.synchronizer.synchronize()
    expect(await harness.files.hasFile(changed)).toBe(true)
    expect((await harness.remote()).coverPath).toBe(changed)
    expect(harness.books.get('book-1')?.coverPath).toBe(changed)
  })

  it('pulls the path and cover without downloading the book', async () => {
    const harness = await setup([pulledBook])
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
    const cover = coverPath(await sha1Hex(new Blob([bytes])))
    await writeStorageBytes(harness.files, cover, bytes)
    await harness.files.writeText(harness.stored, 'book')
    await harness.files.writeText(
      recordPath,
      JSON.stringify({ simpleId: 'book-1', filePath: harness.stored, coverPath: cover, handle: null }),
    )
    const download = vi.spyOn(harness.files, 'downloadFile')
    await harness.synchronizer.synchronize()

    const book = harness.books.get('book-1')!
    expect(book).toMatchObject({ filePath: harness.stored, coverPath: cover, fileSynced: true })
    expect(harness.covers.get('book-1')?.cover).toBe(jpeg)
    expect(download).not.toHaveBeenCalledWith(harness.stored)
    expect(harness.saveFile).not.toHaveBeenCalled()

    await harness.files.writeText(
      recordPath,
      JSON.stringify({ simpleId: 'book-1', filePath: harness.stored, coverStatus: 'done' }),
    )
    await harness.synchronizer.synchronize()
    expect(harness.books.get('book-1')?.coverPath).toBeUndefined()
  })

  it('holds the first push until queued extraction ends', async () => {
    const harness = await setup()
    await harness.synchronizer.start()
    const runNow = vi.spyOn(idleScheduler, 'runNow')
    harness.books.set('book-1', localBook({ coverStatus: 'pending' }))
    markExtractPending('book-1')
    await harness.synchronizer.synchronize()
    expect(harness.posts).toHaveLength(0)

    harness.covers.set('book-1', { simpleId: 'book-1', cover: jpeg })
    harness.books.set('book-1', localBook({ coverStatus: 'done', author: 'Jane' }))
    settleExtract('book-1')
    expect(runNow).toHaveBeenCalledTimes(1)
    runNow.mockRestore()
    await harness.synchronizer.synchronize()
    expect(await harness.remote()).toMatchObject({ coverStatus: 'done', author: 'Jane' })
    expect((await harness.remote()).coverPath).toMatch(/^covers\//)
    await harness.synchronizer.dispose()
  })

  it('pushes anyway when extraction stalls', async () => {
    const harness = await setup()
    await harness.synchronizer.start()
    const runNow = vi.spyOn(idleScheduler, 'runNow')
    harness.books.set('book-1', localBook({ coverStatus: 'pending' }))
    markExtractPending('book-1')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await harness.synchronizer.synchronize()
      expect(harness.posts).toHaveLength(0)
      vi.advanceTimersByTime(extractWaitLimitMs)
      expect(runNow).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
      runNow.mockRestore()
    }
    await harness.synchronizer.synchronize()
    settleExtract('book-1')
    expect(await harness.remote()).toMatchObject({ coverStatus: 'pending' })
    await harness.synchronizer.dispose()
  })

  it('pushes metadata extracted while the book uploaded', async () => {
    const harness = await setup()
    harness.books.set('book-1', localBook({ coverStatus: 'pending' }))
    harness.readFile.mockImplementationOnce(async () => {
      harness.books.set('book-1', localBook({ coverStatus: 'done', author: 'Jane' }))
      return new Blob(['book'])
    })
    await harness.synchronizer.synchronize()
    expect(await harness.remote()).toMatchObject({ coverStatus: 'done', author: 'Jane', filePath: harness.stored })
  })

  it('marks a pulled cover done and leaves a lost one pending', async () => {
    const harness = await setup([pulledBook])
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
    const cover = coverPath(await sha1Hex(new Blob([bytes])))
    await harness.files.writeText(
      recordPath,
      JSON.stringify({ simpleId: 'book-1', filePath: harness.stored, coverPath: cover, coverStatus: 'done' }),
    )
    harness.books.set('book-1', localBook({ filePath: harness.stored, coverPath: cover }))
    await harness.synchronizer.synchronize()
    expect(harness.books.get('book-1')?.coverStatus).toBe('pending')
    expect(harness.books.get('book-1')?.coverPath).toBeUndefined()

    harness.books.clear()
    await writeStorageBytes(harness.files, cover, bytes)
    await harness.files.writeText(
      recordPath,
      JSON.stringify({ simpleId: 'book-1', filePath: harness.stored, coverPath: cover, coverStatus: 'pending' }),
    )
    await harness.synchronizer.synchronize()
    expect(harness.books.get('book-1')?.coverStatus).toBe('done')
  })

  it('keeps local extraction over an older unextracted record and pushes it back', async () => {
    const harness = await setup([pulledBook])
    await harness.files.writeText(harness.stored, 'book')
    harness.books.set('book-1', localBook({
      filePath: harness.stored,
      fileName: 'book.epub',
      title: 'Real title',
      author: 'Jane',
      coverStatus: 'done',
      serverTime: '2026-01-01T00:00:00.000Z',
    }))
    await harness.files.writeText(recordPath, JSON.stringify({
      simpleId: 'book-1',
      filePath: harness.stored,
      fileName: 'book.epub',
      title: 'book.epub',
      coverStatus: 'pending',
      lastReadDate: 9,
    }))
    await harness.synchronizer.synchronize()
    const merged = { title: 'Real title', author: 'Jane', coverStatus: 'done', lastReadDate: 9 }
    expect(harness.books.get('book-1')).toMatchObject(merged)
    expect(await harness.remote()).toMatchObject(merged)
  })

  it('removes remote files on opt-out and retries after a failure', async () => {
    const harness = await setup()
    harness.covers.set('book-1', { simpleId: 'book-1', cover: jpeg })
    harness.books.set('book-1', localBook())
    await harness.synchronizer.synchronize()
    const { coverPath: cover } = await harness.remote()

    await harness.kv.set(TableNames.ResourceSettingsTableName, 'book-1', {
      simpleId: 'book-1',
      sync: { allowSync: false },
    })
    harness.books.set('book-1', localBook({ filePath: harness.stored, coverPath: cover, fileSynced: false }))
    vi.spyOn(harness.files, 'deleteFile').mockRejectedValueOnce(new Error('offline'))
    await harness.synchronizer.synchronize()
    expect(harness.books.get('book-1')?.filePath).toBe(harness.stored)

    await harness.synchronizer.synchronize()
    expect(harness.books.get('book-1')?.filePath).toBeUndefined()
    expect(harness.books.get('book-1')?.coverPath).toBeUndefined()
    expect(harness.books.get('book-1')?.fileSynced).toBe(false)
    for (const path of [harness.stored, cover, recordPath]) {
      expect(await harness.files.hasFile(path)).toBe(false)
    }
    expect(harness.posts.at(-1)?.body).toMatchObject({ datas: [{ key: 'book-1', allowSync: false }] })
  })

  it('clears the path when another device opts out', async () => {
    const harness = await setup([{ ...pulledBook, allowSync: false }])
    harness.books.set('book-1', localBook({
      filePath: harness.stored,
      coverPath: coverPath('c'.repeat(40)),
      fileSynced: true,
    }))
    await harness.synchronizer.synchronize()
    expect(harness.books.get('book-1')?.filePath).toBeUndefined()
    expect(harness.books.get('book-1')?.coverPath).toBeUndefined()
    expect(harness.books.get('book-1')?.fileSynced).toBe(false)
  })
})

describe('switchSource', () => {
  it('keeps the old source when the new source fails', async () => {
    const nextFiles = new MemoryFileStorage()
    const harness = await createHarness({
      pullFails: true,
      createFiles: () => nextFiles,
    })
    harness.marks.set('mark-1', createMark({ serverTime: '2026-01-01T00:00:00.000Z' }))
    await harness.synchronizer.initialize()
    await expect(harness.synchronizer.switchSource('google-drive')).rejects.toThrow('pull failed')
    expect(harness.synchronizer.source).toBe('official')
    expect(await harness.files.hasFile(itemPath(TableNames.MarksTableName, 'mark-1'))).toBe(false)
    await harness.synchronizer.dispose()
  })

  it('uploads recorded book and cover files that the new storage lacks', async () => {
    const nextFiles = new MemoryFileStorage()
    const harness = await createHarness({ withBooks: true, createFiles: () => nextFiles })
    harness.covers.set('book-1', { simpleId: 'book-1', cover: 'data:image/jpeg;base64,/9j/4A==' })
    harness.books.set('book-1', { id: 1, simpleId: 'book-1', handle: 'local-book' })
    await harness.synchronizer.initialize()
    await harness.synchronizer.synchronize()
    const { filePath: book, coverPath: cover } = harness.books.get('book-1')!

    await harness.synchronizer.switchSource('google-drive')
    expect(await nextFiles.hasFile(book!)).toBe(true)
    expect(await nextFiles.hasFile(cover!)).toBe(true)
    const record = await nextFiles.readText(itemPath(TableNames.ResourceTableName, 'book-1'))
    expect(JSON.parse(record!)).toMatchObject({ filePath: book, coverPath: cover })
    await harness.synchronizer.dispose()
  })

  it('writes later syncs to the new storage after a successful switch', async () => {
    const nextFiles = new MemoryFileStorage()
    const harness = await createHarness({
      createFiles: () => nextFiles,
    })
    harness.marks.set('mark-1', createMark({ serverTime: '2026-01-01T00:00:00.000Z' }))
    await harness.synchronizer.initialize()
    await harness.synchronizer.switchSource('google-drive')

    expect(harness.synchronizer.source).toBe('google-drive')
    expect(await nextFiles.hasFile(itemPath(TableNames.MarksTableName, 'mark-1'))).toBe(true)

    harness.marks.set('mark-1', createMark({ text: 'after-switch', serverTime: null }))
    await harness.synchronizer.synchronize()
    expect(await nextFiles.readText(itemPath(TableNames.MarksTableName, 'mark-1'))).toContain('after-switch')
    expect(await harness.files.hasFile(itemPath(TableNames.MarksTableName, 'mark-1'))).toBe(false)
    await harness.synchronizer.dispose()
  })
})
