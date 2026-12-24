import { EventEmitter, EventNames } from '@foxycape/core/kernal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IAccount } from '@/account'
import { CloudAccountPrefs } from '@/cloud/CloudAccountPrefs'
import type { Resource } from '@/resource'
import { BookSyncResolver } from '@/cloud/BookSyncResolver'
import { CloudAssistant } from '@/cloud/CloudAssistant'
import { CloudDataSynchronizer } from '@/cloud/CloudDataSynchronizer'
import { CloudSyncEvents } from '@/cloud/CloudSyncEvents'
import { CloudSyncSettingsStore } from '@/cloud/CloudSyncSettingsStore'
import { DeletedDataStorage } from '@/cloud/DeletedDataStorage'
import { SynchronizedDataConvert } from '@/cloud/SynchronizedDataConvert'
import { SynchronizedExecuter, syncRequestTimeoutMs } from '@/cloud/SynchronizedExecuter'
import {
  CLOUD_SYNC_OFF_WARN_MS,
  CLOUD_SYNC_STALE_MS,
  checkRequireSync,
  isBookInSyncSet,
  resolveCloudSyncHealth,
  parseSegmentSummarySyncKey,
  resourceLocalKey,
  resourceSyncKey,
  segmentSummarySyncKey,
} from '@/cloud'
import { SyncTableRegistry } from '@/cloud/SyncTableRegistry'
import type { IObjectBackend } from '@/object-store'
import { OSS_STORAGE_FULL_CODE } from '@/oss'
import type { IDeletedItemStorage } from '@/storage/IDeletedItemStorage'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { IStorage } from '@/storage/IStorage'
import { MemoryDeletedItemStorage } from './storage/MemoryDeletedItemStorage'
import { consumePendingStorageFullNotice, UserEventNames } from '@/user/UserEventNames'
import type { User } from '@/user/types'
import { isPaidPlanTier, resolveUserPlanTier } from '@/user-center/plans/planTypes'

const canSync = (user: unknown) => isPaidPlanTier(resolveUserPlanTier(user as User | undefined))
import { TableNames } from '@/storage/TableNames'
import { patchResourceSettings } from '@/storage/resourceSettings'
import type { IFileVisitor } from '@/fileVisitor'
import type { IApiClient } from '@/api/IApiClient'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'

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

const createAccount = (user?: Partial<User>): IAccount =>
  ({
    getUser: async () =>
      user
        ? ({
            id: 'user-1',
            currentFileLength: 0,
            maxFileLength: 100,
            enableCloudDataSync: false,
            ...user,
          } as User)
        : undefined,
    getOwnerId: async () => user?.id ?? 'user-1',
    saveUser: async () => undefined,
    refreshUser: async () => undefined,
    adjustCurrentFileLength: async (delta: number) => {
      if (!user || !Number.isFinite(delta)) {
        return
      }
      user.currentFileLength = Math.max(0, (user.currentFileLength ?? 0) + delta)
    },
  }) as IAccount

const emptyList = async () => []

const createStorage = (
  kv = new MemoryKVStorage(),
  resources: Resource[] = [],
  deletedItem: IDeletedItemStorage = new MemoryDeletedItemStorage(),
): IStorage =>
  ({
    kv,
    mark: {
      listByOwner: emptyList,
      get: async () => undefined,
      put: async () => undefined,
      delete: async () => undefined,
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
      listByResource: emptyList,
      listByResourceAndUrl: emptyList,
      listByResourceAndLanguage: emptyList,
      listByResourceAndType: emptyList,
      listByResourceAndContentType: emptyList,
      get: async () => undefined,
      put: async () => undefined,
      delete: async () => undefined,
    },
    resource: {
      list: async () => resources,
      get: async (_ownerId: string, id: number) =>
        resources.find((item) => item.id === id),
      getBySimpleId: async (_ownerId: string, simpleId: string) =>
        resources.find((item) => item.simpleId === simpleId),
      getByResourceId: async (_ownerId: string, resourceId: string) =>
        resources.find((item) => item.resourceId === resourceId),
      update: async () => undefined,
      add: async (_ownerId: string, resource: Resource) => resource,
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
    deletedItem,
  }) as unknown as IStorage

const createBook = (overrides: Partial<Resource> = {}): Resource => ({
  id: 1,
  simpleId: 'book-1',
  resourceId: 'sha-book-1',
  title: 'Foxy',
  ownerId: 'user-1',
  ...overrides,
})

describe('resourceSyncKey', () => {
  it('uses simpleId as the synchronizer key', () => {
    expect(resourceSyncKey({ simpleId: 'book-1' })).toBe('book-1')
    expect(resourceSyncKey({ simpleId: '  book-1  ' })).toBe('book-1')
    expect(resourceSyncKey({})).toBeUndefined()
  })

  it('uses simpleId as the local sync index', () => {
    expect(resourceLocalKey({ simpleId: 'book-1' })).toBe('book-1')
    expect(resourceLocalKey({ simpleId: '  book-1  ' })).toBe('book-1')
    expect(resourceLocalKey({ simpleId: '' })).toBeUndefined()
    expect(resourceLocalKey({})).toBeUndefined()
  })
})

describe('segmentSummarySyncKey', () => {
  it('joins simpleId and segmentId with a colon so hyphenated hashes stay intact', () => {
    const simpleId = 'sha-cross-device'
    const segmentId = 'a'.repeat(64)
    expect(segmentSummarySyncKey(simpleId, segmentId)).toBe(`${simpleId}:${segmentId}`)
    expect(parseSegmentSummarySyncKey(`${simpleId}:${segmentId}`)).toEqual({
      simpleId,
      segmentId,
    })
  })

  it('rejects a hyphen join that would split the file hash', () => {
    const broken = parseSegmentSummarySyncKey('sha-cross-device-aaaabbbb')
    expect(broken).toBeUndefined()
    expect(segmentSummarySyncKey('', 'seg')).toBe('')
    expect(parseSegmentSummarySyncKey('only-resource')).toBeUndefined()
  })
})

describe('SyncTableRegistry resources', () => {
  it('indexes bookshelf rows by simpleId', async () => {
    const hashed = createBook({ id: 12, simpleId: 'book-hashed', resourceId: 'sha-cross-device' })
    const localOnly = createBook({ id: 13, simpleId: 'book-local', resourceId: '' })
    const registry = new SyncTableRegistry(
      createStorage(new MemoryKVStorage(), [hashed, localOnly]),
      createAccount({ id: 'user-1' }),
    )
    const table = registry.get(TableNames.ResourceTableName)
    const listed = await table?.list('user-1')

    expect([...(listed?.keys() ?? [])].sort()).toEqual(['book-hashed', 'book-local'])
    expect(await table?.get('user-1', 'book-local')).toMatchObject({ id: 13 })
    expect(await table?.get('user-1', 'book-hashed')).toMatchObject({ id: 12 })
    expect(await table?.get('user-1', 'sha-cross-device')).toBeUndefined()
  })

  it('inserts a pulled resource that only has simpleId', async () => {
    const add = vi.fn(async (_ownerId: string, resource: Resource) => resource)
    const book = createBook({ id: undefined, resourceId: '' })
    const storage = createStorage(new MemoryKVStorage(), [])
    storage.resource.add = add
    const table = new SyncTableRegistry(storage, createAccount({ id: 'user-1' })).get(
      TableNames.ResourceTableName,
    )

    await table?.set('user-1', 'book-1', book, 'server')

    expect(add).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ simpleId: 'book-1' }),
      'server',
    )
  })

  it('updates an existing row when the payload has no resourceId', async () => {
    const update = vi.fn()
    const book = createBook({ resourceId: '' })
    const storage = createStorage(new MemoryKVStorage(), [book])
    storage.resource.update = update
    const table = new SyncTableRegistry(storage, createAccount({ id: 'user-1' })).get(
      TableNames.ResourceTableName,
    )

    await table?.set('user-1', 'book-1', { ...book, title: 'Updated', serverTime: '2026-02-01T00:00:00.000Z' })

    expect(update).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ id: 1, simpleId: 'book-1', title: 'Updated' }),
      undefined,
    )
  })

  it('passes the storage origin when inserting a pulled resource', async () => {
    const add = vi.fn(async (_ownerId: string, resource: Resource) => resource)
    const storage = createStorage()
    storage.resource.add = add
    const table = new SyncTableRegistry(storage, createAccount({ id: 'user-1' })).get(
      TableNames.ResourceTableName,
    )
    const book = createBook({ id: undefined, resourceId: 'sha-new-book' })

    await table?.set('user-1', 'sha-new-book', book, 'server')

    expect(add).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ simpleId: 'book-1', resourceId: 'sha-new-book' }),
      'server',
    )
    expect(add.mock.calls[0]?.[1]).not.toHaveProperty('id')
  })

  it('inserts a pulled resource without the other device id', async () => {
    const add = vi.fn(async (_ownerId: string, resource: Resource) => resource)
    const storage = createStorage()
    storage.resource.add = add
    const table = new SyncTableRegistry(storage, createAccount({ id: 'user-1' })).get(
      TableNames.ResourceTableName,
    )

    await table?.set(
      'user-1',
      'sha-new-book',
      createBook({ id: 42, simpleId: 'book-remote', resourceId: 'sha-new-book', title: 'Remote' }),
      'server',
    )

    expect(add).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ simpleId: 'book-remote', resourceId: 'sha-new-book', title: 'Remote' }),
      'server',
    )
    expect(add.mock.calls[0]?.[1]).not.toHaveProperty('id')
  })

  it('updates the simpleId match before a resourceId that equals another simpleId', async () => {
    const update = vi.fn()
    const byFile = createBook({ id: 1, simpleId: 'book-a', resourceId: 'sha-cross' })
    const bySimpleId = createBook({ id: 2, simpleId: 'sha-cross', resourceId: 'sha-other' })
    const storage = createStorage(new MemoryKVStorage(), [byFile, bySimpleId])
    storage.resource.update = update
    const table = new SyncTableRegistry(storage, createAccount({ id: 'user-1' })).get(
      TableNames.ResourceTableName,
    )

    await table?.set('user-1', 'sha-cross', {
      id: 99,
      simpleId: 'sha-cross',
      resourceId: 'sha-cross',
      title: 'From other device',
    })

    expect(update).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ id: 2, simpleId: 'sha-cross', resourceId: 'sha-cross', title: 'From other device' }),
      undefined,
    )
  })
})

describe('SyncTableRegistry segment-summaries', () => {
  it('indexes rows as simpleId:segmentId and can get/delete that pair', async () => {
    const simpleId = 'sha-cross-device'
    const segmentId = 'b'.repeat(64)
    const row = {
      id: segmentId,
      simpleId,
      segmentId,
      ownerId: 'user-1',
      summary: 'chapter one',
    }
    const get = vi.fn(async () => row)
    const del = vi.fn(async () => undefined)
    const storage = createStorage()
    storage.segmentSummary = {
      ...storage.segmentSummary,
      listByOwner: async () => [row],
      get,
      delete: del,
    }
    const table = new SyncTableRegistry(storage, createAccount({ id: 'user-1' })).get(
      TableNames.SegmentSummariesTableName,
    )
    const listed = await table?.list('user-1')
    const key = `${simpleId}:${segmentId}`
    expect([...listed?.keys() ?? []]).toEqual([key])
    await table?.get('user-1', key)
    expect(get).toHaveBeenCalledWith('user-1', simpleId, segmentId)
    await table?.delete('user-1', key)
    expect(del).toHaveBeenCalledWith('user-1', simpleId, segmentId, undefined)
  })
})

describe('isBookInSyncSet', () => {
  it('treats an explicit false as excluded in every scope', () => {
    expect(isBookInSyncSet(false, 'all')).toBe(false)
    expect(isBookInSyncSet(false, 'selected')).toBe(false)
  })

  it('includes unmarked books only for all-books scope', () => {
    expect(isBookInSyncSet(undefined, 'all')).toBe(true)
    expect(isBookInSyncSet(undefined, 'selected')).toBe(false)
  })

  it('includes explicitly opted-in books in selected scope', () => {
    expect(isBookInSyncSet(true, 'selected')).toBe(true)
    expect(isBookInSyncSet(true, 'all')).toBe(true)
  })
})

describe('BookSyncResolver pending rows', () => {
  it('forces a push when an included book has no serverTime', async () => {
    const pending = createBook({
      simpleId: 'pending',
      serverTime: null,
      remoteResourceId: 'oss-1',
    })
    const synced = createBook({
      id: 2,
      simpleId: 'synced',
      serverTime: '2026-01-01T00:00:00.000Z',
      remoteResourceId: 'oss-2',
    })
    const storage = createStorage(new MemoryKVStorage(), [pending, synced])
    const resolver = new BookSyncResolver(storage, createAccount({ id: 'user-1' }))
    await resolver.refresh()

    expect(resolver.hasUnpushedResource('all')).toBe(true)
    expect(resolver.hasUnpushedResource('selected')).toBe(false)
  })

  it('includes a selected book whose cloud id has not been pushed', async () => {
    const book = createBook({ serverTime: null, remoteResourceId: 'oss-9' })
    const storage = createStorage(new MemoryKVStorage(), [book])
    await patchResourceSettings(storage.kv, { simpleId: book.simpleId }, 'sync', { allowSync: true })
    const resolver = new BookSyncResolver(storage, createAccount({ id: 'user-1' }))
    await resolver.refresh()

    expect(resolver.hasUnpushedResource('selected')).toBe(true)
  })

  it('ignores an opted-out book with an empty serverTime', async () => {
    const book = createBook({ serverTime: null, remoteResourceId: 'oss-1' })
    const storage = createStorage(new MemoryKVStorage(), [book])
    await patchResourceSettings(storage.kv, { simpleId: book.simpleId }, 'sync', { allowSync: false })
    const resolver = new BookSyncResolver(storage, createAccount({ id: 'user-1' }))
    await resolver.refresh()

    expect(resolver.hasUnpushedResource('all')).toBe(false)
  })
})

describe('checkRequireSync', () => {
  it('requires a missing serverTime and a matching owner', () => {
    expect(checkRequireSync({ ownerId: 'user-1' }, 'user-1')).toBe(true)
    expect(checkRequireSync({ ownerId: 'user-1', serverTime: null }, 'user-1')).toBe(true)
    expect(checkRequireSync({ ownerId: 'user-1', serverTime: '2026-01-01' }, 'user-1')).toBe(false)
    expect(checkRequireSync({ ownerId: 'other' }, 'user-1')).toBe(false)
    expect(checkRequireSync('plain', 'user-1')).toBe(false)
  })
})

describe('DeletedDataStorage', () => {
  const createDeletedStorage = () => {
    const deletedItems = new MemoryDeletedItemStorage()
    const storage = new DeletedDataStorage({
      deletedItems,
      owner: createAccount({ id: 'user-1' }),
    })
    return { deletedItems, storage }
  }

  it('groups tombstones by ownerId', async () => {
    const { deletedItems, storage } = createDeletedStorage()

    await storage.setItems(TableNames.MarksTableName, ['m1', 'm2'])

    expect(await deletedItems.listKeys('user-1', TableNames.MarksTableName)).toEqual(['m1', 'm2'])
    expect(await deletedItems.listKeys('', TableNames.MarksTableName)).toEqual([])
  })

  it('keeps every key when many appends run together', async () => {
    const { deletedItems, storage } = createDeletedStorage()
    const keys = Array.from({ length: 40 }, (_, index) => `k${index}`)

    await Promise.all(keys.map((key) => storage.setItems(TableNames.MarksTableName, [key])))

    expect((await deletedItems.listKeys('user-1', TableNames.MarksTableName)).slice().sort()).toEqual(
      keys.slice().sort(),
    )
  })

  it('drops only the key removed while another append is in flight', async () => {
    const { deletedItems, storage } = createDeletedStorage()
    await storage.setItems(TableNames.MarksTableName, ['a'])

    await Promise.all([
      storage.setItems(TableNames.MarksTableName, ['b']),
      storage.deleteItems(TableNames.MarksTableName, ['a']),
    ])

    expect(await deletedItems.listKeys('user-1', TableNames.MarksTableName)).toEqual(['b'])
  })

  it('stores a repeated key once', async () => {
    const { deletedItems, storage } = createDeletedStorage()

    await Promise.all([
      storage.setItems(TableNames.MarksTableName, ['a', 'a']),
      storage.setItems(TableNames.MarksTableName, ['a']),
    ])

    expect(await deletedItems.listKeys('user-1', TableNames.MarksTableName)).toEqual(['a'])
  })

  it('keeps another owner when the current owner list becomes empty', async () => {
    const { deletedItems, storage } = createDeletedStorage()
    await deletedItems.add('user-1', TableNames.MarksTableName, ['mine'], 1)
    await deletedItems.add('user-2', TableNames.MarksTableName, ['theirs'], 1)

    await storage.deleteItems(TableNames.MarksTableName, ['mine'])

    expect(await deletedItems.listKeys('user-1', TableNames.MarksTableName)).toEqual([])
    expect(await deletedItems.listKeys('user-2', TableNames.MarksTableName)).toEqual(['theirs'])
  })
})

describe('SynchronizedDataConvert', () => {
  it('does not push a local book when the file upload does not return a cloud id', async () => {
    const book = createBook({ handle: 'book.epub' })
    const storage = createStorage(new MemoryKVStorage(), [book])
    const resolver = new BookSyncResolver(storage, createAccount({ id: 'user-1' }))
    await resolver.refresh()
    const uploadOfficialFile = vi.fn(async (resource: Resource) => resource)
    const convert = new SynchronizedDataConvert({
      cloudAssistant: {
        synchronizeResource: async (resource: Resource) => resource,
        uploadOfficialFile,
      } as unknown as CloudAssistant,
      bookResolver: resolver,
      getScope: () => 'all',
    })

    const payload = await convert.localToServerData(TableNames.ResourceTableName, 'book-1', book)

    expect(uploadOfficialFile).toHaveBeenCalledWith(book)
    expect(payload).toBeNull()
  })

  it('uploads this book through OSS before pushing its metadata', async () => {
    const book = createBook({ handle: 'book.epub' })
    const storage = createStorage(new MemoryKVStorage(), [book])
    const resolver = new BookSyncResolver(storage, createAccount({ id: 'user-1' }))
    await resolver.refresh()
    const synchronizeResource = vi.fn(async (resource: Resource) => ({
      ...resource,
      remoteCover: 'https://cdn.example/cover.jpg',
    }))
    const uploadOfficialFile = vi.fn(async (resource: Resource) => ({
      ...resource,
      remoteResourceId: 'oss-9',
    }))
    const convert = new SynchronizedDataConvert({
      cloudAssistant: { synchronizeResource, uploadOfficialFile } as unknown as CloudAssistant,
      bookResolver: resolver,
      getScope: () => 'all',
    })

    const payload = (await convert.localToServerData(
      TableNames.ResourceTableName,
      '1',
      book,
    )) as Resource

    expect(synchronizeResource).toHaveBeenCalled()
    expect(uploadOfficialFile).toHaveBeenCalled()
    expect(payload.remoteResourceId).toBe('oss-9')
    expect(payload.remoteCover).toBe('https://cdn.example/cover.jpg')
    expect(payload.handle).toBeNull()
    expect(payload.opfs).toBeUndefined()
    expect(payload).not.toHaveProperty('id')
  })

  it('skips a book marked do-not-sync and orphan rows', async () => {
    const book = createBook({ allowSync: false })
    const storage = createStorage(new MemoryKVStorage(), [book])
    await patchResourceSettings(
      storage.kv,
      { simpleId: book.simpleId },
      'sync',
      { allowSync: false },
    )
    const resolver = new BookSyncResolver(storage, createAccount({ id: 'user-1' }))
    await resolver.refresh()
    const convert = new SynchronizedDataConvert({
      cloudAssistant: {
        synchronizeResource: async (resource: Resource) => resource,
      } as CloudAssistant,
      bookResolver: resolver,
      getScope: () => 'all',
    })

    expect(await convert.localToServerData(TableNames.ResourceTableName, '1', book)).toBeNull()
    expect(
      await convert.localToServerData(TableNames.MarksTableName, 'm1', {
        markId: 'm1',
        resourceId: 'missing-book',
      }),
    ).toBeNull()
  })

  it('force-pushes opted-out metadata once after an official file is revoked', async () => {
    const book = createBook({
      allowSync: false,
      revokedRemoteResourceId: 'oss-9',
      handle: 'opfs://book.epub',
      opfs: true,
    })
    const storage = createStorage(new MemoryKVStorage(), [book])
    await patchResourceSettings(
      storage.kv,
      { simpleId: book.simpleId },
      'sync',
      { allowSync: false },
    )
    const resolver = new BookSyncResolver(storage, createAccount({ id: 'user-1' }))
    await resolver.refresh()
    const synchronizeResource = vi.fn(async (resource: Resource) => resource)
    const convert = new SynchronizedDataConvert({
      cloudAssistant: { synchronizeResource } as unknown as CloudAssistant,
      bookResolver: resolver,
      getScope: () => 'all',
    })

    const payload = (await convert.localToServerData(
      TableNames.ResourceTableName,
      '1',
      book,
    )) as Resource & { handle?: unknown; opfs?: boolean }

    expect(synchronizeResource).not.toHaveBeenCalled()
    expect(payload.allowSync).toBe(false)
    expect(payload.remoteResourceId).toBeUndefined()
    expect(payload.revokedRemoteResourceId).toBeUndefined()
    expect(payload.handle).toBeNull()
    expect(payload.opfs).toBeUndefined()
  })

  it('keeps a pulled shelf row that only has simpleId', async () => {
    const convert = new SynchronizedDataConvert({
      cloudAssistant: {
        synchronizeResource: async (resource: Resource) => resource,
      } as CloudAssistant,
      bookResolver: new BookSyncResolver(createStorage(), createAccount({ id: 'user-1' })),
      getScope: () => 'all',
    })

    const pulled = await convert.serverToLocalData(TableNames.ResourceTableName, 'book-1', {
      id: 7,
      simpleId: 'book-1',
      title: 'Foxy',
    })
    expect(pulled?.key).toBe('book-1')
    expect(pulled?.value).toMatchObject({ simpleId: 'book-1', title: 'Foxy' })
    expect(
      await convert.serverToLocalData(TableNames.ResourceTableName, 'missing', { title: 'No id' }),
    ).toBeUndefined()
    expect(
      await convert.localToServerData(
        TableNames.ResourceTableName,
        'book-1',
        createBook({ resourceId: '', remoteResourceId: 'oss-1' }),
      ),
    ).toMatchObject({ simpleId: 'book-1', resourceId: '', remoteResourceId: 'oss-1' })
  })

  it('syncs shelf metadata without waiting for a file hash', async () => {
    const book = createBook({ resourceId: '', handle: 'book.epub', remoteResourceId: 'oss-1' })
    const storage = createStorage(new MemoryKVStorage(), [book])
    const resolver = new BookSyncResolver(storage, createAccount({ id: 'user-1' }))
    await resolver.refresh()
    const synchronizeResource = vi.fn(async (resource: Resource) => resource)
    const convert = new SynchronizedDataConvert({
      cloudAssistant: { synchronizeResource } as unknown as CloudAssistant,
      bookResolver: resolver,
      getScope: () => 'all',
    })

    const payload = (await convert.localToServerData(
      TableNames.ResourceTableName,
      '1',
      book,
    )) as Resource

    expect(synchronizeResource).toHaveBeenCalled()
    expect(payload.simpleId).toBe('book-1')
    expect(payload.resourceId).toBe('')
    expect(payload.remoteResourceId).toBe('oss-1')
  })

  it('stringifies Date issueDate fields pulled from the server', async () => {
    const convert = new SynchronizedDataConvert({
      cloudAssistant: {
        synchronizeResource: async (resource: Resource) => resource,
      } as CloudAssistant,
      bookResolver: new BookSyncResolver(createStorage(), createAccount({ id: 'user-1' })),
      getScope: () => 'all',
    })
    const issueDate = new Date('2020-01-01T00:00:00.000Z')
    const aiIssueDate = new Date('2019-06-15T12:00:00.000Z')

    const pulled = await convert.serverToLocalData(TableNames.ResourceTableName, 'book-1', {
      simpleId: 'book-1',
      issueDate: issueDate as unknown as string,
      aiMetadata: { issueDate: aiIssueDate as unknown as string },
    })

    expect(pulled?.value).toMatchObject({
      issueDate: '2020-01-01T00:00:00.000Z',
      aiMetadata: { issueDate: '2019-06-15T12:00:00.000Z' },
    })
  })

  it('keeps the local remoteResourceId when a pulled resource omits it', async () => {
    const book = createBook({ remoteResourceId: 'oss-local' })
    const storage = createStorage(new MemoryKVStorage(), [book])
    const resolver = new BookSyncResolver(storage, createAccount({ id: 'user-1' }))
    await resolver.refresh()
    const convert = new SynchronizedDataConvert({
      cloudAssistant: {
        synchronizeResource: async (resource: Resource) => resource,
      } as CloudAssistant,
      bookResolver: resolver,
      getScope: () => 'all',
    })

    const pulled = await convert.serverToLocalData(TableNames.ResourceTableName, 'book-1', {
      simpleId: 'book-1',
      title: 'From server',
    })

    expect((pulled?.value as Resource).remoteResourceId).toBe('oss-local')
    expect((pulled?.value as Resource).id).toBe(book.id)
    expect((pulled?.value as Resource).simpleId).toBe(book.simpleId)
  })

  it('matches a pulled row by simpleId before a legacy file hash', async () => {
    const byFile = createBook({ id: 1, simpleId: 'book-a', resourceId: 'sha-cross' })
    const bySimpleId = createBook({ id: 2, simpleId: 'sha-cross', resourceId: 'sha-other' })
    const storage = createStorage(new MemoryKVStorage(), [byFile, bySimpleId])
    const resolver = new BookSyncResolver(storage, createAccount({ id: 'user-1' }))
    await resolver.refresh()
    const convert = new SynchronizedDataConvert({
      cloudAssistant: {
        synchronizeResource: async (resource: Resource) => resource,
      } as CloudAssistant,
      bookResolver: resolver,
      getScope: () => 'all',
    })

    const pulled = await convert.serverToLocalData(TableNames.ResourceTableName, 'sha-cross', {
      id: 99,
      resourceId: 'sha-cross',
      simpleId: 'sha-cross',
      title: 'From other device',
    })

    expect(pulled?.value).toMatchObject({
      id: 2,
      simpleId: 'sha-cross',
      resourceId: 'sha-cross',
      title: 'From other device',
    })
  })
})

describe('CloudAssistant', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    consumePendingStorageFullNotice()
  })

  it('uploads a local cover through OSS and writes remoteCover', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        ({
          blob: async () => new Blob(['cover'], { type: 'image/jpeg' }),
        }) as Response,
    )
    const upload = vi.fn(async () => ({
      success: true,
      data: { fileCdnUrl: 'https://cdn.example/cover.jpg' },
    }))
    const updates: Resource[] = []
    const book = createBook()
    const storage = createStorage()
    storage.cover.get = async () => ({
      simpleId: 'book-1',
      customCover: 'data:image/jpeg;base64,QQ==',
    })
    storage.resource.update = async (_ownerId, resource) => {
      updates.push(resource)
    }
    const assistant = new CloudAssistant({
      objectBackend: { kind: 'official', uploadFile: upload } as unknown as IObjectBackend,
      storage,
      account: createAccount({ id: 'user-1' }),
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
    })

    const next = await assistant.synchronizeResource(book)

    expect(upload).toHaveBeenCalledWith('Foxy.jpg', expect.any(Blob), 'cover', {
      timeout: 600 * 1000,
    })
    expect(next.remoteCover).toBe('https://cdn.example/cover.jpg')
    expect(updates[0]?.remoteCover).toBe('https://cdn.example/cover.jpg')
  })

  it('throws when OSS reports storage full', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        ({
          blob: async () => new Blob(['cover'], { type: 'image/jpeg' }),
        }) as Response,
    )
    const book = createBook()
    const storage = createStorage()
    storage.cover.get = async () => ({
      simpleId: 'book-1',
      cover: 'data:image/jpeg;base64,QQ==',
    })
    const assistant = new CloudAssistant({
      objectBackend: {
        kind: 'official',
        uploadFile: async () => ({
          success: false,
          code: OSS_STORAGE_FULL_CODE,
        }),
      } as unknown as IObjectBackend,
      storage,
      account: createAccount({ id: 'user-1', currentFileLength: 10, maxFileLength: 20 }),
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
    })

    await expect(assistant.synchronizeResource(book)).rejects.toThrow(/storage space has been used up/)
    expect(consumePendingStorageFullNotice()).toBe(true)
  })

  it('skips official uploads and notifies when storage is already full', async () => {
    const uploadFile = vi.fn()
    const assistant = new CloudAssistant({
      objectBackend: { kind: 'official', uploadFile } as unknown as IObjectBackend,
      storage: createStorage(),
      account: createAccount({ id: 'user-1', currentFileLength: 20, maxFileLength: 20 }),
      fileVisitor: { readFile: async () => new Blob(['book']) } as IFileVisitor,
    })

    const next = await assistant.uploadOfficialFile(createBook({ handle: 'opfs://book.epub' }))

    expect(uploadFile).not.toHaveBeenCalled()
    expect(next.remoteResourceId).toBeUndefined()
    expect(consumePendingStorageFullNotice()).toBe(true)
  })

  it('uploads a local file with simpleId and does not store a SHA-1', async () => {
    const updates: Resource[] = []
    const book = createBook({ resourceId: '', handle: 'book.epub' })
    const storage = createStorage()
    storage.resource.update = async (_ownerId, resource) => {
      updates.push(resource)
    }
    const uploadFile = vi.fn(async () => ({
      success: true,
      data: { resourceId: 'oss-1', currentFileLength: 12 },
    }))
    const assistant = new CloudAssistant({
      objectBackend: {
        kind: 'official',
        uploadFile,
      } as unknown as IObjectBackend,
      storage,
      account: createAccount({ id: 'user-1' }),
      fileVisitor: { readFile: async () => new Blob(['book-bytes']) } as IFileVisitor,
    })

    const next = await assistant.uploadOfficialFile(book)

    expect(updates[0]?.resourceId).toBe('')
    expect(next.resourceId).toBe('')
    expect(next.remoteResourceId).toBe('oss-1')
    expect(next.fileSynced).toBeUndefined()
    expect(uploadFile).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Blob),
      'content',
      { timeout: 600 * 1000 },
      'book-1',
    )
  })

  it('refreshes the user when a content upload omits currentFileLength', async () => {
    const refreshUser = vi.fn(async () => undefined)
    const saveUser = vi.fn()
    const assistant = new CloudAssistant({
      objectBackend: {
        kind: 'official',
        uploadFile: async () => ({
          success: true,
          data: { resourceId: 'oss-1' },
        }),
      } as unknown as IObjectBackend,
      storage: createStorage(),
      account: {
        ...createAccount({ id: 'user-1', currentFileLength: 10 }),
        saveUser,
        refreshUser,
      } as IAccount,
      fileVisitor: { readFile: async () => new Blob(['book-bytes']) } as IFileVisitor,
    })

    const next = await assistant.uploadOfficialFile(createBook({ handle: 'book.epub' }))

    expect(next.remoteResourceId).toBe('oss-1')
    expect(next.fileSynced).toBeUndefined()
    expect(refreshUser).toHaveBeenCalledWith(true)
    expect(saveUser).not.toHaveBeenCalled()
  })

  it('writes currentFileLength from a content upload without refreshing the user', async () => {
    const refreshUser = vi.fn(async () => undefined)
    const profile = { id: 'user-1', currentFileLength: 10, maxFileLength: 100 }
    const saveUser = vi.fn(async (user: User) => {
      profile.currentFileLength = user.currentFileLength
    })
    const assistant = new CloudAssistant({
      objectBackend: {
        kind: 'official',
        uploadFile: async () => ({
          success: true,
          data: { resourceId: 'oss-2', currentFileLength: 40 },
        }),
      } as unknown as IObjectBackend,
      storage: createStorage(),
      account: {
        ...createAccount(profile),
        getUser: async () => profile as User,
        saveUser,
        refreshUser,
      } as IAccount,
      fileVisitor: { readFile: async () => new Blob(['book-bytes']) } as IFileVisitor,
    })

    await assistant.uploadOfficialFile(createBook({ handle: 'book.epub' }))

    expect(profile.currentFileLength).toBe(40)
    expect(saveUser).toHaveBeenCalled()
    expect(refreshUser).not.toHaveBeenCalled()
  })

  it('does not upload a book file that already has a drive customFileId', async () => {
    const uploadFile = vi.fn()
    const book = createBook({ customFileId: 'drive-1', handle: 'https://drive.example/file' })
    const assistant = new CloudAssistant({
      objectBackend: { kind: 'official', uploadFile } as unknown as IObjectBackend,
      storage: createStorage(),
      account: createAccount({ id: 'user-1' }),
      fileVisitor: { readFile: async () => new Blob(['book']) } as IFileVisitor,
    })

    const next = await assistant.uploadOfficialFile(book)

    expect(uploadFile).not.toHaveBeenCalled()
    expect(next.customFileId).toBe('drive-1')
    expect(next.remoteResourceId).toBeUndefined()
    expect(next.fileSynced).toBeUndefined()
  })

  it('revokes an official file and writes the updated quota', async () => {
    const revokeContent = vi.fn(async () => ({
      success: true,
      data: { currentFileLength: 40 },
    }))
    const profile = { id: 'user-1', currentFileLength: 90, maxFileLength: 200 }
    const saveUser = vi.fn(async (user: User) => {
      profile.currentFileLength = user.currentFileLength
    })
    const assistant = new CloudAssistant({
      objectBackend: { kind: 'official', uploadFile: async () => ({ success: false }), revokeContent } as IObjectBackend,
      storage: createStorage(),
      account: {
        ...createAccount(profile),
        getUser: async () => profile as User,
        saveUser,
      } as IAccount,
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
    })

    await assistant.revokeOfficialFile(createBook({ remoteResourceId: 'oss-9' }))

    expect(revokeContent).toHaveBeenCalledWith('oss-9')

    await assistant.revokeOfficialFiles([
      createBook({ remoteResourceId: 'oss-9' }),
      createBook({ id: 2, remoteResourceId: 'oss-10' }),
    ])
    expect(revokeContent).toHaveBeenCalledWith('oss-9,oss-10')
    expect(saveUser).toHaveBeenCalled()
    expect(profile.currentFileLength).toBe(40)
  })

  it('revokes official files in batches of 1000 and keeps the last quota', async () => {
    const revokeContent = vi
      .fn()
      .mockResolvedValueOnce({ success: true, data: { currentFileLength: 80 } })
      .mockResolvedValueOnce({ success: true, data: { currentFileLength: 12 } })
    const profile = { id: 'user-1', currentFileLength: 90, maxFileLength: 200 }
    const saveUser = vi.fn(async (user: User) => {
      profile.currentFileLength = user.currentFileLength
    })
    const assistant = new CloudAssistant({
      objectBackend: { kind: 'official', uploadFile: async () => ({ success: false }), revokeContent } as IObjectBackend,
      storage: createStorage(),
      account: {
        ...createAccount(profile),
        getUser: async () => profile as User,
        saveUser,
      } as IAccount,
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
    })
    const resources = Array.from({ length: 1001 }, (_, index) =>
      createBook({ id: index + 1, remoteResourceId: `oss-${index + 1}` }),
    )

    await assistant.revokeOfficialFiles(resources)

    expect(revokeContent).toHaveBeenCalledTimes(2)
    expect(String(revokeContent.mock.calls[0]?.[0]).split(',')).toHaveLength(1000)
    expect(revokeContent.mock.calls[1]?.[0]).toBe('oss-1001')
    expect(profile.currentFileLength).toBe(12)
  })

  it('does not write quota when a later revoke batch fails', async () => {
    const revokeContent = vi
      .fn()
      .mockResolvedValueOnce({ success: true, data: { currentFileLength: 80 } })
      .mockResolvedValueOnce({ success: false, description: 'busy' })
    const saveUser = vi.fn()
    const assistant = new CloudAssistant({
      objectBackend: { kind: 'official', uploadFile: async () => ({ success: false }), revokeContent } as IObjectBackend,
      storage: createStorage(),
      account: { ...createAccount({ id: 'user-1' }), saveUser } as IAccount,
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
    })
    const resources = Array.from({ length: 1001 }, (_, index) =>
      createBook({ id: index + 1, remoteResourceId: `oss-${index + 1}` }),
    )

    await expect(assistant.revokeOfficialFiles(resources)).rejects.toThrow(/busy/)
    expect(revokeContent).toHaveBeenCalledTimes(2)
    expect(saveUser).not.toHaveBeenCalled()
  })

  it('does not change local state when revoke fails', async () => {
    const saveUser = vi.fn()
    const assistant = new CloudAssistant({
      objectBackend: {
        kind: 'official',
        uploadFile: async () => ({ success: false }),
        revokeContent: async () => ({ success: false, description: 'busy' }),
      } as IObjectBackend,
      storage: createStorage(),
      account: { ...createAccount({ id: 'user-1' }), saveUser } as IAccount,
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
    })

    await expect(assistant.revokeOfficialFile(createBook({ remoteResourceId: 'oss-9' }))).rejects.toThrow(/busy/)
    expect(saveUser).not.toHaveBeenCalled()
  })

  it('skips revoke when the book has no official file', async () => {
    const revokeContent = vi.fn()
    const assistant = new CloudAssistant({
      objectBackend: { kind: 'official', uploadFile: async () => ({ success: false }), revokeContent } as IObjectBackend,
      storage: createStorage(),
      account: createAccount({ id: 'user-1' }),
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
    })

    await assistant.revokeOfficialFile(createBook())

    expect(revokeContent).not.toHaveBeenCalled()
  })
})

describe('SynchronizedExecuter quota reconcile', () => {
  const createExecuter = (
    refreshUser: IAccount['refreshUser'],
    post: IApiClient['post'] = async () => ({
      success: true,
      data: { serverTime: '2026-01-01T00:00:00.000Z' },
    }),
  ) => {
    const kv = new MemoryKVStorage()
    const account = {
      ...createAccount({ id: 'user-1' }),
      refreshUser,
    } as IAccount
    const deletedItems = new MemoryDeletedItemStorage()
    const storage = createStorage(kv, [], deletedItems)
    const deleted = new DeletedDataStorage({ deletedItems, owner: account })
    const bookResolver = new BookSyncResolver(storage, account)
    const executer = new SynchronizedExecuter({
      apiClient: {
        get: async () => ({}),
        post,
      } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      kv,
      account,
      registry: new SyncTableRegistry(storage, account),
      deletedDataStorage: deleted,
      convert: new SynchronizedDataConvert({
        cloudAssistant: {
          synchronizeResource: async (resource: Resource) => resource,
        } as CloudAssistant,
        bookResolver,
        getScope: () => 'all',
      }),
      settings: new CloudSyncSettingsStore(kv),
      bookResolver,
    })
    return { executer, deleted, kv }
  }

  it('refreshes the user once after a resource delete push succeeds', async () => {
    const refreshUser = vi.fn(async () => undefined)
    const { executer, deleted } = createExecuter(refreshUser)
    await deleted.setItems(TableNames.ResourceTableName, ['sha-1', 'sha-2'])

    await executer.executePushData([TableNames.ResourceTableName])

    expect(refreshUser).toHaveBeenCalledTimes(1)
    expect(refreshUser).toHaveBeenCalledWith(true)
  })

  it('does not refresh the user when a push has no resource deletes', async () => {
    const refreshUser = vi.fn(async () => undefined)
    const { executer, deleted } = createExecuter(refreshUser)
    await deleted.setItems(TableNames.MarksTableName, ['m1'])

    await executer.executePushData([TableNames.MarksTableName])

    expect(refreshUser).not.toHaveBeenCalled()
  })

  it('removes only the keys in the successful push', async () => {
    const refreshUser = vi.fn(async () => undefined)
    let deletedStorage: DeletedDataStorage | undefined
    const post = vi.fn(async () => {
      await deletedStorage?.setItems(TableNames.ResourceTableName, ['sha-new'])
      return { success: true, data: { serverTime: '2026-01-01T00:00:00.000Z' } }
    })
    const { executer, deleted } = createExecuter(refreshUser, post)
    deletedStorage = deleted
    await deleted.setItems(TableNames.ResourceTableName, ['sha-1', 'sha-2'])

    await executer.executePushData([TableNames.ResourceTableName])

    expect(await deleted.listKeys(TableNames.ResourceTableName)).toEqual(['sha-new'])
  })

  it('uploads a book that already has serverTime when it has no cloud file', async () => {
    const book = createBook({ serverTime: '2026-01-01T00:00:00.000Z' })
    const updates: Resource[] = []
    const kv = new MemoryKVStorage()
    const account = createAccount({ id: 'user-1' })
    const storage = createStorage(kv, [book])
    storage.resource.update = async (_ownerId: string, resource: Resource) => {
      updates.push(resource)
    }
    const bookResolver = new BookSyncResolver(storage, account)
    const executer = new SynchronizedExecuter({
      apiClient: {
        get: async () => ({}),
        post: async (url: string) =>
          String(url).includes('getputurls')
            ? { success: true, data: [] }
            : { success: true, data: { serverTime: '2026-02-01T00:00:00.000Z' } },
      } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      kv,
      account,
      registry: new SyncTableRegistry(storage, account),
      deletedDataStorage: new DeletedDataStorage({
        deletedItems: new MemoryDeletedItemStorage(),
        owner: account,
      }),
      convert: new SynchronizedDataConvert({
        cloudAssistant: {
          synchronizeResource: async (resource: Resource) => ({
            ...resource,
            remoteResourceId: 'oss-new',
          }),
        } as CloudAssistant,
        bookResolver,
        getScope: () => 'all',
      }),
      settings: new CloudSyncSettingsStore(kv),
      bookResolver,
    })

    await executer.executePushData([TableNames.ResourceTableName])

    expect(updates[0]?.remoteResourceId).toBe('oss-new')
    expect(updates[0]?.serverTime).toBe('2026-02-01T00:00:00.000Z')
    expect(updates[0]?.fileSynced).toBe(true)
  })

  it('marks a drive book synced only after the resource push succeeds', async () => {
    const book = createBook({
      customFileId: 'drive-1',
      from: 'googledrive',
      handle: 'https://drive.example/file',
    })
    const updates: Resource[] = []
    const uploadOfficialFile = vi.fn()
    const kv = new MemoryKVStorage()
    const account = createAccount({ id: 'user-1' })
    const storage = createStorage(kv, [book])
    storage.resource.update = async (_ownerId: string, resource: Resource) => {
      updates.push(resource)
    }
    const bookResolver = new BookSyncResolver(storage, account)
    const executer = new SynchronizedExecuter({
      apiClient: {
        get: async () => ({}),
        post: async (url: string) =>
          String(url).includes('getputurls')
            ? { success: true, data: [] }
            : { success: true, data: { serverTime: '2026-02-01T00:00:00.000Z' } },
      } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      kv,
      account,
      registry: new SyncTableRegistry(storage, account),
      deletedDataStorage: new DeletedDataStorage({
        deletedItems: new MemoryDeletedItemStorage(),
        owner: account,
      }),
      convert: new SynchronizedDataConvert({
        cloudAssistant: {
          synchronizeResource: async (resource: Resource) => resource,
          uploadOfficialFile,
        } as unknown as CloudAssistant,
        bookResolver,
        getScope: () => 'all',
      }),
      settings: new CloudSyncSettingsStore(kv),
      bookResolver,
    })

    await executer.executePushData([TableNames.ResourceTableName])

    expect(uploadOfficialFile).not.toHaveBeenCalled()
    expect(updates[0]?.remoteResourceId).toBeUndefined()
    expect(updates[0]?.customFileId).toBe('drive-1')
    expect(updates[0]?.fileSynced).toBe(true)
  })

  it('marks a pulled resource synced when the metadata lands', async () => {
    const book = createBook({ customFileId: 'drive-1', from: 'googledrive' })
    const updates: Resource[] = []
    const kv = new MemoryKVStorage()
    const account = createAccount({ id: 'user-1' })
    const storage = createStorage(kv, [book])
    storage.resource.update = async (_ownerId: string, resource: Resource) => {
      updates.push(resource)
    }
    const bookResolver = new BookSyncResolver(storage, account)
    await bookResolver.refresh()
    const executer = new SynchronizedExecuter({
      apiClient: {
        get: async () => ({
          success: true,
          data: {
            datas: [
              {
                tableName: TableNames.ResourceTableName,
                key: 'book-1',
                value: JSON.stringify({
                  simpleId: 'book-1',
                  customFileId: 'drive-1',
                  from: 'googledrive',
                  title: 'Foxy',
                }),
                updateTime: '2026-02-01T00:00:00.000Z',
              },
            ],
            serverTime: '2026-02-01T00:00:00.000Z',
          },
        }),
        post: async () => ({ success: true }),
      } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      kv,
      account,
      registry: new SyncTableRegistry(storage, account),
      deletedDataStorage: new DeletedDataStorage({
        deletedItems: new MemoryDeletedItemStorage(),
        owner: account,
      }),
      convert: new SynchronizedDataConvert({
        cloudAssistant: {
          synchronizeResource: async (resource: Resource) => resource,
        } as CloudAssistant,
        bookResolver,
        getScope: () => 'all',
      }),
      settings: new CloudSyncSettingsStore(kv),
      bookResolver,
    })

    await executer.executePullData()

    expect(updates[0]?.customFileId).toBe('drive-1')
    expect(updates[0]?.serverTime).toBe('2026-02-01T00:00:00.000Z')
    expect(updates[0]?.fileSynced).toBe(true)
  })

  it('does not restore a pulled book that still has a local tombstone', async () => {
    const added: Resource[] = []
    const kv = new MemoryKVStorage()
    const account = createAccount({ id: 'user-1' })
    const deletedItems = new MemoryDeletedItemStorage()
    await deletedItems.add('user-1', TableNames.ResourceTableName, ['book-1'], Date.now())
    const storage = createStorage(kv, [], deletedItems)
    storage.resource.add = async (_ownerId: string, resource: Resource) => {
      added.push(resource)
      return resource
    }
    const bookResolver = new BookSyncResolver(storage, account)
    const executer = new SynchronizedExecuter({
      apiClient: {
        get: async () => ({
          success: true,
          data: {
            datas: [
              {
                tableName: TableNames.ResourceTableName,
                key: 'book-1',
                value: JSON.stringify({
                  simpleId: 'book-1',
                  title: 'Foxy',
                  remoteResourceId: 'oss-1',
                }),
                updateTime: '2026-03-01T00:00:00.000Z',
              },
            ],
            serverTime: '2026-03-01T00:00:00.000Z',
          },
        }),
        post: async () => ({ success: true }),
      } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      kv,
      account,
      registry: new SyncTableRegistry(storage, account),
      deletedDataStorage: new DeletedDataStorage({
        deletedItems,
        owner: account,
      }),
      convert: new SynchronizedDataConvert({
        cloudAssistant: {
          synchronizeResource: async (resource: Resource) => resource,
        } as CloudAssistant,
        bookResolver,
        getScope: () => 'all',
      }),
      settings: new CloudSyncSettingsStore(kv),
      bookResolver,
    })

    await executer.executePullData()

    expect(added).toEqual([])
    expect(await deletedItems.listKeys('user-1', TableNames.ResourceTableName)).toEqual(['book-1'])
  })

  it('pushes simpleId for a book that has no file hash', async () => {
    const book = createBook({ resourceId: undefined })
    const updates: Resource[] = []
    const posts: Array<{ url: string; data: unknown }> = []
    const kv = new MemoryKVStorage()
    const account = createAccount({ id: 'user-1' })
    const storage = createStorage(kv, [book])
    storage.resource.update = async (_ownerId: string, resource: Resource) => {
      updates.push(resource)
    }
    const bookResolver = new BookSyncResolver(storage, account)
    const executer = new SynchronizedExecuter({
      apiClient: {
        get: async () => ({}),
        post: async (url: string, data?: unknown) => {
          posts.push({ url: String(url), data })
          return String(url).includes('getputurls')
            ? { success: true, data: [] }
            : { success: true, data: { serverTime: '2026-02-01T00:00:00.000Z' } }
        },
      } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      kv,
      account,
      registry: new SyncTableRegistry(storage, account),
      deletedDataStorage: new DeletedDataStorage({
        deletedItems: new MemoryDeletedItemStorage(),
        owner: account,
      }),
      convert: new SynchronizedDataConvert({
        cloudAssistant: {
          synchronizeResource: async (resource: Resource) => ({
            ...resource,
            resourceId: 'sha-computed',
            remoteResourceId: 'oss-new',
          }),
        } as CloudAssistant,
        bookResolver,
        getScope: () => 'all',
      }),
      settings: new CloudSyncSettingsStore(kv),
      bookResolver,
    })

    await executer.executePushData([TableNames.ResourceTableName])

    const push = posts.find((item) => item.url.includes('/reader/synchronizer/push'))
    expect(push?.data).toMatchObject({
      datas: [{ key: 'book-1', resourceId: 'book-1' }],
    })
    expect(updates[0]?.resourceId).toBeUndefined()
    expect(updates[0]?.remoteResourceId).toBe('oss-new')
    expect(updates[0]?.fileSynced).toBe(true)
  })

  it('does not reupload a cloud-less book that already has serverTime on a continuation pass', async () => {
    const book = createBook({ serverTime: '2026-01-01T00:00:00.000Z' })
    const synchronizeResource = vi.fn(async (resource: Resource) => ({
      ...resource,
      remoteResourceId: 'oss-new',
    }))
    const kv = new MemoryKVStorage()
    const account = createAccount({ id: 'user-1' })
    const storage = createStorage(kv, [book])
    const bookResolver = new BookSyncResolver(storage, account)
    const executer = new SynchronizedExecuter({
      apiClient: {
        get: async () => ({}),
        post: async () => ({ success: true, data: { serverTime: '2026-02-01T00:00:00.000Z' } }),
      } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      kv,
      account,
      registry: new SyncTableRegistry(storage, account),
      deletedDataStorage: new DeletedDataStorage({
        deletedItems: new MemoryDeletedItemStorage(),
        owner: account,
      }),
      convert: new SynchronizedDataConvert({
        cloudAssistant: { synchronizeResource } as CloudAssistant,
        bookResolver,
        getScope: () => 'all',
      }),
      settings: new CloudSyncSettingsStore(kv),
      bookResolver,
    })

    await executer.executePushData([TableNames.ResourceTableName], { skipPendingCloudFile: true })

    expect(synchronizeResource).not.toHaveBeenCalled()
  })

  it('pushes the remaining books when one resource file cannot be read', async () => {
    const broken = createBook({ id: 1, simpleId: 'broken', resourceId: 'sha-broken' })
    const healthy = createBook({ id: 2, simpleId: 'healthy', resourceId: 'sha-healthy' })
    const seen: string[] = []
    const posts: Array<{ url: string; data: unknown }> = []
    const kv = new MemoryKVStorage()
    const account = createAccount({ id: 'user-1' })
    const storage = createStorage(kv, [broken, healthy])
    const bookResolver = new BookSyncResolver(storage, account)
    const skippedResourceKeys = new Set<string>()
    const executer = new SynchronizedExecuter({
      apiClient: {
        get: async () => ({}),
        post: async (url: string, data?: unknown) => {
          posts.push({ url: String(url), data })
          return String(url).includes('getputurls')
            ? { success: true, data: [] }
            : { success: true, data: { serverTime: '2026-02-01T00:00:00.000Z' } }
        },
      } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      kv,
      account,
      registry: new SyncTableRegistry(storage, account),
      deletedDataStorage: new DeletedDataStorage({
        deletedItems: new MemoryDeletedItemStorage(),
        owner: account,
      }),
      convert: new SynchronizedDataConvert({
        cloudAssistant: {
          synchronizeResource: async (resource: Resource) => {
            seen.push(resource.simpleId ?? '')
            if (resource.simpleId === 'broken') {
              throw new Error('File is empty')
            }
            return { ...resource, remoteResourceId: 'oss-healthy' }
          },
        } as CloudAssistant,
        bookResolver,
        getScope: () => 'all',
      }),
      settings: new CloudSyncSettingsStore(kv),
      bookResolver,
    })

    await executer.executePushData([TableNames.ResourceTableName], { skippedResourceKeys })

    const push = posts.find((item) => item.url.includes('/reader/synchronizer/push'))
    expect(push?.data).toMatchObject({
      datas: [{ key: 'healthy', resourceId: 'healthy' }],
    })
    expect(skippedResourceKeys.has('broken')).toBe(true)
    expect(broken.serverTime).toBeUndefined()
    expect(broken.remoteResourceId).toBeUndefined()

    seen.length = 0
    await executer.executePushData([TableNames.ResourceTableName], { skippedResourceKeys })

    expect(seen).not.toContain('broken')
  })

  it('writes allowSync true when the re-enabled book is pushed again', async () => {
    const book = createBook({ serverTime: '2026-01-01T00:00:00.000Z' })
    const posts: Array<{ url: string; data: unknown }> = []
    const kv = new MemoryKVStorage()
    const account = createAccount({ id: 'user-1' })
    const storage = createStorage(kv, [book])
    await patchResourceSettings(kv, { simpleId: book.simpleId }, 'sync', { allowSync: true })
    const bookResolver = new BookSyncResolver(storage, account)
    await bookResolver.refresh()
    const executer = new SynchronizedExecuter({
      apiClient: {
        get: async () => ({}),
        post: async (url: string, data?: unknown) => {
          posts.push({ url: String(url), data })
          return String(url).includes('getputurls')
            ? { success: true, data: [] }
            : { success: true, data: { serverTime: '2026-02-01T00:00:00.000Z' } }
        },
      } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      kv,
      account,
      registry: new SyncTableRegistry(storage, account),
      deletedDataStorage: new DeletedDataStorage({
        deletedItems: new MemoryDeletedItemStorage(),
        owner: account,
      }),
      convert: new SynchronizedDataConvert({
        cloudAssistant: {
          synchronizeResource: async (resource: Resource) => ({
            ...resource,
            remoteResourceId: 'oss-new',
          }),
        } as CloudAssistant,
        bookResolver,
        getScope: () => 'all',
      }),
      settings: new CloudSyncSettingsStore(kv),
      bookResolver,
    })

    await executer.executePushData([TableNames.ResourceTableName])

    const push = posts.find((item) => item.url.includes('/reader/synchronizer/push'))
    expect(push?.data).toMatchObject({
      datas: [{ key: 'book-1', allowSync: true }],
    })
    expect(await kv.get(TableNames.ResourceSettingsTableName, 'book-1')).toEqual({
      simpleId: 'book-1',
      sync: { allowSync: true },
    })
  })

  it('writes allowSync false for the one-shot opted-out metadata push', async () => {
    const book = createBook({
      revokedRemoteResourceId: 'oss-9',
      serverTime: '2026-01-01T00:00:00.000Z',
    })
    const posts: Array<{ url: string; data: unknown }> = []
    const kv = new MemoryKVStorage()
    const account = createAccount({ id: 'user-1' })
    const storage = createStorage(kv, [book])
    await patchResourceSettings(kv, { simpleId: book.simpleId }, 'sync', { allowSync: false })
    const bookResolver = new BookSyncResolver(storage, account)
    await bookResolver.refresh()
    const executer = new SynchronizedExecuter({
      apiClient: {
        get: async () => ({}),
        post: async (url: string, data?: unknown) => {
          posts.push({ url: String(url), data })
          return String(url).includes('getputurls')
            ? { success: true, data: [] }
            : { success: true, data: { serverTime: '2026-02-01T00:00:00.000Z' } }
        },
      } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      kv,
      account,
      registry: new SyncTableRegistry(storage, account),
      deletedDataStorage: new DeletedDataStorage({
        deletedItems: new MemoryDeletedItemStorage(),
        owner: account,
      }),
      convert: new SynchronizedDataConvert({
        cloudAssistant: {
          synchronizeResource: async (resource: Resource) => resource,
        } as CloudAssistant,
        bookResolver,
        getScope: () => 'all',
      }),
      settings: new CloudSyncSettingsStore(kv),
      bookResolver,
    })

    await executer.executePushData([TableNames.ResourceTableName])

    const push = posts.find((item) => item.url.includes('/reader/synchronizer/push'))
    expect(push?.data).toMatchObject({
      datas: [{ key: 'book-1', allowSync: false }],
    })
  })
})

describe('CloudDataSynchronizer', () => {
  it('ignores server-origin changes and tombstones only synced rows when sync is off', async () => {
    const kv = new MemoryKVStorage()
    const deletedItems = new MemoryDeletedItemStorage()
    await kv.set(TableNames.SyncedTablesTableName, TableNames.MarksTableName, TableNames.MarksTableName)
    const events = new EventEmitter()
    const synchronizer = new CloudDataSynchronizer({
      events,
      apiClient: { get: async () => ({}), post: async () => ({}) } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      storage: createStorage(kv, [], deletedItems),
      account: createAccount({ id: 'user-1', enableCloudDataSync: false }),
      objectBackend: { kind: 'official', uploadFile: async () => ({ success: false }) } as IObjectBackend,
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
      canSync,
      settings: new CloudSyncSettingsStore(kv),
    })
    await synchronizer.initialize()

    events.emit(EventNames.TableDataChange, TableNames.MarksTableName, 'set', { key: 'm1' }, 'server')
    await vi.waitFor(async () => {
      expect(await kv.get(TableNames.SyncedTablesTableName, TableNames.MarksTableName)).toBe(
        TableNames.MarksTableName,
      )
    })

    events.emit(EventNames.TableDataChange, TableNames.MarksTableName, 'delete', { key: 'm1' })
    await vi.waitFor(async () => {
      expect(await kv.get(TableNames.SyncedTablesTableName, TableNames.MarksTableName)).toBeUndefined()
    })
    expect(await deletedItems.listKeys('user-1', TableNames.MarksTableName)).toEqual([])

    events.emit(EventNames.TableDataChange, TableNames.MarksTableName, 'delete', {
      key: 'm1',
      serverTime: '2026-01-01T00:00:00.000Z',
    })
    await vi.waitFor(async () => {
      expect(await deletedItems.listKeys('user-1', TableNames.MarksTableName)).toEqual(['m1'])
    })
    await synchronizer.dispose()
  })

  it('applies account book sync scope on initialize and refresh', async () => {
    const kv = new MemoryKVStorage()
    const settings = new CloudSyncSettingsStore(kv)
    const profile: Partial<User> = {
      id: 'user-1',
      enableCloudDataSync: false,
      bookSyncScope: 'selected',
    }
    const events = new EventEmitter()
    const synchronizer = new CloudDataSynchronizer({
      events,
      apiClient: { get: async () => ({}), post: async () => ({}) } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      storage: createStorage(kv),
      account: createAccount(profile),
      objectBackend: { kind: 'official', uploadFile: async () => ({ success: false }) } as IObjectBackend,
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
      canSync,
      settings,
    })
    await synchronizer.initialize()
    expect(settings.bookSyncScope).toBe('selected')

    profile.bookSyncScope = 'all'
    events.emit(UserEventNames.RefreshUserSuccessfully)
    await vi.waitFor(() => {
      expect(settings.bookSyncScope).toBe('all')
    })
    await synchronizer.dispose()
  })

  it('subtracts official usage when a locally deleted book occupied storage', async () => {
    const kv = new MemoryKVStorage()
    const events = new EventEmitter()
    const profile: Partial<User> = {
      id: 'user-1',
      enableCloudDataSync: true,
      isVip: 1,
      vipState: { purchasetype: 2, expired: false, serviceKind: 'basic' },
      currentFileLength: 1000,
    }
    const synchronizer = new CloudDataSynchronizer({
      events,
      apiClient: { get: async () => ({}), post: async () => ({}) } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      storage: createStorage(kv),
      account: createAccount(profile),
      objectBackend: { kind: 'official', uploadFile: async () => ({ success: false }) } as IObjectBackend,
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
      canSync,
      settings: new CloudSyncSettingsStore(kv),
    })
    await synchronizer.initialize()

    events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'delete', {
      key: 'book-1',
      resource: { resourceId: 'book-1', remoteResourceId: 'oss-1', size: 250 },
    })
    await vi.waitFor(() => {
      expect(profile.currentFileLength).toBe(750)
    })
    await synchronizer.dispose()
  })

  it('does not subtract official usage when the book was never uploaded', async () => {
    const kv = new MemoryKVStorage()
    const deletedItems = new MemoryDeletedItemStorage()
    const events = new EventEmitter()
    const profile: Partial<User> = {
      id: 'user-1',
      enableCloudDataSync: true,
      currentFileLength: 1000,
    }
    const synchronizer = new CloudDataSynchronizer({
      events,
      apiClient: { get: async () => ({}), post: async () => ({}) } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      storage: createStorage(kv, [], deletedItems),
      account: createAccount(profile),
      objectBackend: { kind: 'official', uploadFile: async () => ({ success: false }) } as IObjectBackend,
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
      canSync,
      settings: new CloudSyncSettingsStore(kv),
    })
    await synchronizer.initialize()

    events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'delete', {
      key: 'book-1',
      resource: { resourceId: 'book-1', size: 250 },
    })
    await vi.waitFor(async () => {
      expect(await deletedItems.listKeys('user-1', TableNames.ResourceTableName)).toEqual(['book-1'])
    })
    expect(profile.currentFileLength).toBe(1000)
    await synchronizer.dispose()
  })

  it('records a cloud book tombstone without subtracting usage when sync is off', async () => {
    const kv = new MemoryKVStorage()
    const deletedItems = new MemoryDeletedItemStorage()
    await kv.set(TableNames.SyncedTablesTableName, TableNames.ResourceTableName, TableNames.ResourceTableName)
    const events = new EventEmitter()
    const profile: Partial<User> = {
      id: 'user-1',
      enableCloudDataSync: false,
      currentFileLength: 1000,
    }
    const synchronizer = new CloudDataSynchronizer({
      events,
      apiClient: { get: async () => ({}), post: async () => ({}) } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      storage: createStorage(kv, [], deletedItems),
      account: createAccount(profile),
      objectBackend: { kind: 'official', uploadFile: async () => ({ success: false }) } as IObjectBackend,
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
      canSync,
      settings: new CloudSyncSettingsStore(kv),
    })
    await synchronizer.initialize()

    events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'delete', {
      key: 'book-1',
      resource: { resourceId: 'book-1', remoteResourceId: 'oss-1', size: 250 },
    })
    events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'delete', {
      key: 'book-2',
      resource: { resourceId: 'book-2', serverTime: '2026-01-01T00:00:00.000Z' },
    })
    events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'delete', {
      key: 'book-3',
      resource: { resourceId: 'book-3', fileSynced: true, serverTime: null },
    })
    events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'delete', {
      key: 'book-4',
      resource: { resourceId: 'book-4', size: 250 },
    })
    await vi.waitFor(async () => {
      expect((await deletedItems.listKeys('user-1', TableNames.ResourceTableName)).slice().sort()).toEqual([
        'book-1',
        'book-2',
        'book-3',
      ])
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect((await deletedItems.listKeys('user-1', TableNames.ResourceTableName)).slice().sort()).toEqual([
      'book-1',
      'book-2',
      'book-3',
    ])
    expect(profile.currentFileLength).toBe(1000)
    await synchronizer.dispose()
  })

  it('pushes a delete recorded while sync was off once sync is enabled', async () => {
    const kv = new MemoryKVStorage()
    const deletedItems = new MemoryDeletedItemStorage()
    const events = new EventEmitter()
    const added: Resource[] = []
    const profile: Partial<User> = {
      id: 'user-1',
      enableCloudDataSync: false,
      isVip: 1,
      vipState: { purchasetype: 2, expired: false, serviceKind: 'basic' },
      currentFileLength: 1000,
    }
    const post = vi.fn(async () => ({ success: true, data: { serverTime: '2026-03-01T00:00:00.000Z' } }))
    const storage = createStorage(kv, [], deletedItems)
    storage.resource.add = async (_ownerId: string, resource: Resource) => {
      added.push(resource)
      return resource
    }
    const synchronizer = new CloudDataSynchronizer({
      events,
      apiClient: {
        get: async () => ({
          success: true,
          data: {
            datas: [
              {
                tableName: TableNames.ResourceTableName,
                key: 'book-1',
                value: JSON.stringify({
                  simpleId: 'book-1',
                  title: 'Foxy',
                  remoteResourceId: 'oss-1',
                }),
                updateTime: '2026-03-01T00:00:00.000Z',
              },
            ],
            more: false,
            serverTime: '2026-03-01T00:00:00.000Z',
          },
        }),
        post,
      } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      storage,
      account: createAccount(profile),
      objectBackend: { kind: 'official', uploadFile: async () => ({ success: false }) } as IObjectBackend,
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
      canSync,
      settings: new CloudSyncSettingsStore(kv),
    })
    try {
      await synchronizer.initialize()
      events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'delete', {
        key: 'book-1',
        resource: { simpleId: 'book-1', remoteResourceId: 'oss-1', size: 250 },
      })
      await vi.waitFor(async () => {
        expect(await deletedItems.listKeys('user-1', TableNames.ResourceTableName)).toEqual(['book-1'])
      })
      expect(post).not.toHaveBeenCalled()

      profile.enableCloudDataSync = true
      events.emit(CloudSyncEvents.EnableCloudDataSyncChange, true)

      await vi.waitFor(() => {
        const pushCalls = post.mock.calls.filter((call) => call[0] === '/reader/synchronizer/push')
        expect(pushCalls).toHaveLength(1)
        const datas = (pushCalls[0]?.[1] as { datas: { key: string; isDeleted: number }[] }).datas
        expect(datas.filter((item) => item.isDeleted === 1).map((item) => item.key)).toEqual(['book-1'])
      })
      expect(added).toEqual([])
      expect(profile.currentFileLength).toBe(1000)
    } finally {
      await synchronizer.dispose()
    }
  })

  it('pushes every held delete once releaseSync runs', async () => {
    const kv = new MemoryKVStorage()
    const deletedItems = new MemoryDeletedItemStorage()
    const events = new EventEmitter()
    const post = vi.fn(async () => ({ success: true, data: { serverTime: '2026-01-01T00:00:00.000Z' } }))
    const synchronizer = new CloudDataSynchronizer({
      events,
      apiClient: {
        get: async () => ({ success: true, data: { datas: [], more: false } }),
        post,
      } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      storage: createStorage(kv, [], deletedItems),
      account: createAccount({
        id: 'user-1',
        enableCloudDataSync: true,
        isVip: 1,
        vipState: { purchasetype: 2, expired: false, serviceKind: 'basic' },
      }),
      objectBackend: { kind: 'official', uploadFile: async () => ({ success: false }) } as IObjectBackend,
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
      canSync,
      settings: new CloudSyncSettingsStore(kv),
    })
    const keys = ['book-1', 'book-2', 'book-3']
    synchronizer.holdSync()
    try {
      await synchronizer.initialize()
      await synchronizer.start()
      for (const key of keys) {
        events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'delete', {
          key,
          resource: { resourceId: key },
        })
      }
      await vi.waitFor(async () => {
        expect((await deletedItems.listKeys('user-1', TableNames.ResourceTableName)).slice().sort()).toEqual(
          keys.slice().sort(),
        )
      })
      expect(post).not.toHaveBeenCalled()

      await synchronizer.releaseSync()

      const pushCalls = post.mock.calls.filter((call) => call[0] === '/reader/synchronizer/push')
      expect(pushCalls).toHaveLength(1)
      const datas = (pushCalls[0]?.[1] as { datas: { key: string; isDeleted: number }[] }).datas
      expect(datas.filter((item) => item.isDeleted === 1).map((item) => item.key).sort()).toEqual(
        keys.slice().sort(),
      )
    } finally {
      await synchronizer.dispose()
    }
  })

  it('starts sync when the shelf asks, not during initialize or login', async () => {
    const kv = new MemoryKVStorage()
    const events = new EventEmitter()
    const post = vi.fn(async () => ({ success: true, data: { datas: [], more: false, serverTime: '2026-01-01T00:00:00.000Z' } }))
    const synchronizer = new CloudDataSynchronizer({
      events,
      apiClient: {
        get: async () => ({ success: true, data: { datas: [], more: false } }),
        post,
      } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      storage: createStorage(kv),
      account: createAccount({
        id: 'user-1',
        enableCloudDataSync: true,
        isVip: 1,
        vipState: { purchasetype: 2, expired: false, serviceKind: 'basic' },
      }),
      objectBackend: { kind: 'official', uploadFile: async () => ({ success: false }) } as IObjectBackend,
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
      canSync,
      settings: new CloudSyncSettingsStore(kv),
    })
    await synchronizer.initialize()
    events.emit(UserEventNames.LoginSuccessfully)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(synchronizer.state).toBe('unstart')
    expect(post).not.toHaveBeenCalled()

    await synchronizer.startIfEnabled()
    await vi.waitFor(() => {
      expect(synchronizer.state).not.toBe('unstart')
    })
    await synchronizer.dispose()
  })

  it('marks an unsuccessful pull as a failure and keeps retrying', async () => {
    const kv = new MemoryKVStorage()
    const settings = new CloudSyncSettingsStore(kv)
    const get = vi.fn(async () => ({ success: false }))
    const synchronizer = new CloudDataSynchronizer({
      events: new EventEmitter(),
      apiClient: { get, post: async () => ({ success: true }) } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      storage: createStorage(kv),
      account: createAccount({
        id: 'user-1',
        enableCloudDataSync: true,
        isVip: 1,
        vipState: { purchasetype: 2, expired: false, serviceKind: 'basic' },
      }),
      objectBackend: { kind: 'official', uploadFile: async () => ({ success: false }) } as IObjectBackend,
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
      canSync,
      settings,
    })
    await synchronizer.initialize()
    await synchronizer.startIfEnabled()
    await vi.waitFor(() => {
      expect(synchronizer.state).toBe('exception')
    })
    expect(settings.lastCloudSynchronizationDate).toBeUndefined()
    expect(get).toHaveBeenCalledWith(
      '/reader/synchronizer/pull',
      expect.any(Object),
      true,
      expect.objectContaining({ timeout: syncRequestTimeoutMs }),
    )
    await synchronizer.dispose()
  })

  it('pulls again when the document becomes visible', async () => {
    const kv = new MemoryKVStorage()
    const get = vi.fn(async () => ({
      success: true,
      data: { datas: [], more: false, serverTime: '2026-01-01T00:00:00.000Z' },
    }))
    const synchronizer = new CloudDataSynchronizer({
      events: new EventEmitter(),
      apiClient: { get, post: async () => ({ success: true }) } as IApiClient,
      httpClient: { get: async () => '' } as IHttpClient,
      storage: createStorage(kv),
      account: createAccount({
        id: 'user-1',
        enableCloudDataSync: true,
        isVip: 1,
        vipState: { purchasetype: 2, expired: false, serviceKind: 'basic' },
      }),
      objectBackend: { kind: 'official', uploadFile: async () => ({ success: false }) } as IObjectBackend,
      fileVisitor: { readFile: async () => new Blob() } as IFileVisitor,
      canSync,
      settings: new CloudSyncSettingsStore(kv),
    })
    const visibility = vi.spyOn(document, 'visibilityState', 'get')
    try {
      await synchronizer.initialize()
      await synchronizer.startIfEnabled()
      await vi.waitFor(() => {
        expect(get).toHaveBeenCalledTimes(1)
      })
      visibility.mockReturnValue('hidden')
      document.dispatchEvent(new Event('visibilitychange'))
      expect(get).toHaveBeenCalledTimes(1)

      visibility.mockReturnValue('visible')
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.waitFor(() => {
        expect(get).toHaveBeenCalledTimes(2)
      })
    } finally {
      visibility.mockRestore()
      await synchronizer.dispose()
    }
  })
})

describe('CloudSyncSettingsStore', () => {
  it('caches account prefs locally', async () => {
    const kv = new MemoryKVStorage()
    const settings = new CloudSyncSettingsStore(kv)
    await settings.applyAccountPrefs({ bookSyncScope: 'selected', storageBackend: 'official' })
    expect(settings.bookSyncScope).toBe('selected')
    expect(settings.storageBackend).toBe('official')

    const next = new CloudSyncSettingsStore(kv)
    await next.hydrate()
    expect(next.bookSyncScope).toBe('selected')
  })
})

describe('CloudAccountPrefs', () => {
  it('posts book sync scope with the user update', async () => {
    const user = {
      id: 'user-1',
      enableCloudDataSync: true,
      enableResourceFileSync: true,
    } as User
    const post = vi.fn(async () => ({ success: true }))
    const saveUser = vi.fn()
    const prefs = new CloudAccountPrefs({
      apiClient: { post } as unknown as IApiClient,
      account: {
        getUser: async () => user,
        saveUser,
      } as unknown as IAccount,
    })

    expect(await prefs.update({ bookSyncScope: 'selected' })).toBe(true)
    expect(JSON.parse((post.mock.calls[0]?.[1] as { dataJson: string }).dataJson)).toEqual({
      bookSyncScope: 'selected',
    })
    expect(user.bookSyncScope).toBe('selected')
    expect(saveUser).toHaveBeenCalled()
  })
})

describe('resolveCloudSyncHealth', () => {
  const now = 1_700_000_000_000

  it('is off when sync is disabled and the app is still new', () => {
    expect(
      resolveCloudSyncHealth({
        enabled: false,
        hasError: true,
        lastSyncAt: new Date(now),
        firstUsedAt: now - CLOUD_SYNC_OFF_WARN_MS + 1,
        now,
      }),
    ).toBe('off')
  })

  it('warns after 7 days when sync stays off', () => {
    expect(
      resolveCloudSyncHealth({
        enabled: false,
        hasError: false,
        firstUsedAt: now - CLOUD_SYNC_OFF_WARN_MS,
        now,
      }),
    ).toBe('localRisk')
  })

  it('keeps the last finished result while a later run is in progress', () => {
    expect(
      resolveCloudSyncHealth({
        enabled: true,
        hasError: false,
        lastSyncAt: new Date(now - CLOUD_SYNC_STALE_MS + 1),
        now,
      }),
    ).toBe('ok')
  })

  it('is error after a failed run', () => {
    expect(
      resolveCloudSyncHealth({
        enabled: true,
        hasError: true,
        lastSyncAt: new Date(now),
        now,
      }),
    ).toBe('error')
  })

  it('is ok when the last success is within 10 minutes', () => {
    expect(
      resolveCloudSyncHealth({
        enabled: true,
        hasError: false,
        lastSyncAt: new Date(now - CLOUD_SYNC_STALE_MS + 1),
        now,
      }),
    ).toBe('ok')
  })

  it('is stale when the last success is 10 minutes old or missing', () => {
    expect(
      resolveCloudSyncHealth({
        enabled: true,
        hasError: false,
        lastSyncAt: new Date(now - CLOUD_SYNC_STALE_MS),
        now,
      }),
    ).toBe('stale')
    expect(
      resolveCloudSyncHealth({
        enabled: true,
        hasError: false,
        now,
      }),
    ).toBe('stale')
  })
})
