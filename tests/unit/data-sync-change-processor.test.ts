import { EventEmitter, EventNames } from '@foxycape/core/kernal'
import { describe, expect, it, vi } from 'vitest'
import type { IAccount } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import { BookSyncResolver } from '@/cloud/BookSyncResolver'
import type { ISynchronizedDataConvert } from '@/cloud/SynchronizedDataConvert'
import { CloudSyncSettingsStore } from '@/cloud/CloudSyncSettingsStore'
import { DeletedDataStorage } from '@/cloud/DeletedDataStorage'
import { DataSynchronizer } from '@/data-sync/DataSynchronizer'
import type { IDataSynchronizer } from '@/data-sync/IDataSynchronizer'
import type { ISyncScheduler } from '@/data-sync/ISyncScheduler'
import { createSyncFileStorage } from '@/data-sync/createSyncFileStorage'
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
  const createProcessor = (nextFiles: IFileStorage) =>
    new SyncChangeProcessor({
      apiClient,
      files: nextFiles,
      settings,
      account,
      convert: identityConvert,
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
      account,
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
      account,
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

describe('SyncDataConvert covers', () => {
  it('uploads and restores a cover through file storage', async () => {
    const files = new MemoryFileStorage()
    const covers = new Map<string, ResourceCover>()
    const storage = {
      cover: {
        get: async (_ownerId: string, simpleId: string) => covers.get(simpleId),
        put: async (_ownerId: string, record: ResourceCover) => {
          covers.set(record.simpleId, record)
        },
      },
    } as unknown as IStorage
    const convert = new SyncDataConvert({
      files,
      fileVisitor: {
        readFile: async () => new Blob(['book']),
        saveFile: async () => 'saved-book',
      } as unknown as IFileVisitor,
      storage,
      account: createAccount(),
      bookResolver: {
        isIncluded: () => true,
        isIdIncluded: () => true,
        findSyncedResource: () => undefined,
      } as unknown as BookSyncResolver,
      getScope: () => 'all',
    })
    covers.set('book-1', {
      simpleId: 'book-1',
      cover: 'data:image/jpeg;base64,YQ==',
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('a', { status: 200, headers: { 'Content-Type': 'image/jpeg' } })),
    )

    const pushed = (await convert.localToServerData(TableNames.ResourceTableName, 'book-1', {
      simpleId: 'book-1',
      title: 'Foxy',
      handle: 'local-book',
    } as Resource)) as Resource & { filePath?: string; coverPath?: string }

    const bookSha1 = await sha1Hex(new Blob(['book']))
    const coverSha1 = await sha1Hex(new Blob(['a']))
    expect(pushed.filePath).toBe(filePath(bookSha1))
    expect(pushed.coverPath).toBe(coverPath(coverSha1))
    expect(pushed.filePath).toMatch(/^files\/[0-9a-f]{2}\/[0-9a-f]{40}$/)
    expect(pushed.coverPath).toMatch(/^covers\/[0-9a-f]{2}\/[0-9a-f]{40}$/)
    expect(await files.hasFile(filePath(bookSha1))).toBe(true)
    expect(await files.hasFile(coverPath(coverSha1))).toBe(true)

    covers.clear()
    const pulled = await convert.serverToLocalData(TableNames.ResourceTableName, 'book-1', pushed)
    expect(covers.get('book-1')?.cover).toContain('data:image/jpeg;base64,')
    expect(pulled?.value).not.toHaveProperty('coverPath')
    expect(pulled?.value).not.toHaveProperty('filePath')
    vi.unstubAllGlobals()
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
