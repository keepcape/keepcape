import { describe, expect, it, vi } from 'vitest'
import {
  createSyncRecordJson,
  parseSyncRecordJson,
  stringifySyncRecordJson,
} from '@/data-sync/syncRecordJson'
import { MemoryFileStorage } from '@/data-sync/MemoryFileStorage'
import { itemPath } from '@/data-sync/syncPaths'
import { HttpClient } from '@foxycape/core/kernal/network/HttpClient'
import { createNetdiskRequest } from '@/data-sync/sync-source/create-netdisk-request'
import { authorizeBaidu, authorizeBasic, authorizeBearer } from '@/data-sync/sync-source/authorize-http'
import { syncFileChannel } from '@/data-sync/fileChannelSync'
import { FileSyncChannel } from '@/data-sync/FileSyncChannel'
import { SyncOrchestrator } from '@/data-sync/SyncOrchestrator'
import { SyncScheduler } from '@/data-sync/SyncScheduler'
import { MemoryFileSyncStateStorage } from '@/data-sync/MemoryFileSyncStateStorage'
import { createSyncTableDrivers } from '@/data-sync/tables/createSyncTableDrivers'
import { TableNames } from '@/storage/TableNames'
import type { ISyncTableRegistry } from '@/data-sync/ISyncTableRegistry'
import type { BookSyncResolver } from '@/cloud/BookSyncResolver'
import type { IStorage } from '@/storage/IStorage'
import type { DeletedDataStorage } from '@/cloud/DeletedDataStorage'
import type { IFileStorage } from '@/data-sync/sync-source'

type StoredRow = {
  key: string
  payload: unknown
  updatedAt: number
  syncedAtByChannel: Record<string, number>
}

const createRegistry = (tables: Record<string, Map<string, StoredRow>>) => {
  const registry = {
    listNames: () => Object.keys(tables),
    get: (tableName: string) => {
      const rows = tables[tableName]
      if (!rows) {
        return undefined
      }
      return {
        name: tableName,
        list: async () => new Map([...rows.entries()].map(([key, row]) => [key, row])),
        get: async (_ownerId: string, key: string) => rows.get(key),
        set: async (_ownerId: string, key: string, value: unknown) => {
          rows.set(key, value as StoredRow)
        },
        delete: async (_ownerId: string, key: string) => {
          rows.delete(key)
        },
        toPayload: async (_key: string, value: unknown) => (value as StoredRow).payload,
        fromPayload: async (key: string, payload: unknown) => ({
          key,
          value: { key, payload, updatedAt: 0, syncedAtByChannel: {} },
        }),
      }
    },
  }
  return registry as unknown as ISyncTableRegistry
}

class MemoryDeleted {
  private readonly keys = new Map<string, Set<string>>()

  add = (tableName: string, key: string) => {
    const next = this.keys.get(tableName) ?? new Set<string>()
    next.add(key)
    this.keys.set(tableName, next)
  }

  listKeys = async (tableName: string) => [...(this.keys.get(tableName) ?? [])]

  deleteItems = async (tableName: string, keys: string[]) => {
    const next = this.keys.get(tableName)
    if (!next) {
      return
    }
    for (const key of keys) {
      next.delete(key)
    }
  }
}

const deletedDataStorage = {
  listKeys: async () => [],
  deleteItems: async () => {},
} as unknown as DeletedDataStorage

describe('sync record json', () => {
  it('writes tableName and key into the envelope', () => {
    const record = createSyncRecordJson({
      tableName: 'marks',
      key: 'm1',
      payload: { markId: 'm1' },
      updatedAt: 10,
    })
    expect(JSON.parse(stringifySyncRecordJson(record))).toMatchObject({
      tableName: 'marks',
      key: 'm1',
      deleted: false,
    })
  })

  it('still reads a legacy bare row', () => {
    const parsed = parseSyncRecordJson({ markId: 'm1', simpleId: 'book-1' }, { tableName: 'marks', key: 'm1' })
    expect(parsed).toEqual({ kind: 'legacy', payload: { markId: 'm1', simpleId: 'book-1' } })
  })
})

describe('syncFileChannel', () => {
  it('writes each dirty row as its own json file', async () => {
    const files = new MemoryFileStorage()
    const marks = new Map<string, StoredRow>([
      ['m1', { key: 'm1', payload: { markId: 'm1' }, updatedAt: 1, syncedAtByChannel: {} }],
    ])
    const progress = new Map<string, StoredRow>(
      ['p1', 'p2', 'p3', 'p4'].map((key, index) => [
        key,
        { key, payload: { simpleId: key }, updatedAt: index + 2, syncedAtByChannel: {} },
      ]),
    )
    await syncFileChannel({
      channelId: 'google-drive',
      ownerId: 'owner',
      files,
      stateStorage: new MemoryFileSyncStateStorage(),
      registry: createRegistry({ marks, readingprogress: progress }),
      deletedDataStorage,
    })
    expect(await files.hasFile(itemPath('marks', 'm1'))).toBe(true)
    expect(await files.hasFile(itemPath('readingprogress', 'p1'))).toBe(true)
    expect(await files.hasFile(itemPath('readingprogress', 'p4'))).toBe(true)
    const stored = JSON.parse((await files.readText(itemPath('marks', 'm1'))) ?? '{}') as {
      tableName?: string
      key?: string
    }
    expect(stored).toMatchObject({ tableName: 'marks', key: 'm1' })
  })

  it('lets a new device pull item json rows', async () => {
    const files = new MemoryFileStorage()
    const sourceMarks = new Map<string, StoredRow>([
      ['m1', { key: 'm1', payload: { markId: 'm1' }, updatedAt: 1, syncedAtByChannel: {} }],
    ])
    const sourceProgress = new Map<string, StoredRow>(
      ['p1', 'p2', 'p3', 'p4'].map((key, index) => [
        key,
        { key, payload: { simpleId: key }, updatedAt: index + 2, syncedAtByChannel: {} },
      ]),
    )
    await syncFileChannel({
      channelId: 'google-drive',
      ownerId: 'owner',
      files,
      stateStorage: new MemoryFileSyncStateStorage(),
      registry: createRegistry({ marks: sourceMarks, readingprogress: sourceProgress }),
      deletedDataStorage,
    })

    const targetMarks = new Map<string, StoredRow>()
    const targetProgress = new Map<string, StoredRow>()
    await syncFileChannel({
      channelId: 'google-drive',
      ownerId: 'owner',
      files,
      stateStorage: new MemoryFileSyncStateStorage(),
      registry: createRegistry({ marks: targetMarks, readingprogress: targetProgress }),
      deletedDataStorage,
    })
    expect(targetMarks.get('m1')?.payload).toEqual({ markId: 'm1' })
    expect([...targetProgress.keys()].sort()).toEqual(['p1', 'p2', 'p3', 'p4'])
  })
})

describe('single-source sync', () => {
  const channelDeps = (
    stateStorage: MemoryFileSyncStateStorage,
    registry: ISyncTableRegistry,
    deleted: MemoryDeleted,
  ) => ({
    ownerId: 'owner',
    stateStorage,
    registry,
    deletedDataStorage: deleted as unknown as DeletedDataStorage,
  })

  it('does not write a remote when no source is enabled', async () => {
    const stateStorage = new MemoryFileSyncStateStorage()
    const marks = new Map<string, StoredRow>([
      ['m1', { key: 'm1', payload: { markId: 'm1' }, updatedAt: 1, syncedAtByChannel: {} }],
    ])
    const registry = createRegistry({ marks })
    const deleted = new MemoryDeleted()
    const files = new MemoryFileStorage()
    const google = new FileSyncChannel('google-drive', 'google-drive', files, channelDeps(stateStorage, registry, deleted))
    const orchestrator = new SyncOrchestrator({
      channels: () => [google],
      stateStorage,
      registry,
      deletedDataStorage: deleted as unknown as DeletedDataStorage,
    })
    await orchestrator.start()
    await orchestrator.syncOnce()
    expect(await files.hasFile(itemPath('marks', 'm1'))).toBe(false)
  })

  it('syncs only the enabled source and stores its pull cursor', async () => {
    const stateStorage = new MemoryFileSyncStateStorage()
    await stateStorage.setEnabled('google-drive', 'google-drive', true)
    const marks = new Map<string, StoredRow>([
      ['m1', { key: 'm1', payload: { markId: 'm1' }, updatedAt: 1, syncedAtByChannel: {} }],
    ])
    const registry = createRegistry({ marks })
    const deleted = new MemoryDeleted()
    const googleFiles = new MemoryFileStorage()
    const dropboxFiles = new MemoryFileStorage()
    const google = new FileSyncChannel('google-drive', 'google-drive', googleFiles, channelDeps(stateStorage, registry, deleted))
    const dropbox = new FileSyncChannel('dropbox', 'dropbox', dropboxFiles, channelDeps(stateStorage, registry, deleted))
    const orchestrator = new SyncOrchestrator({
      channels: () => [google, dropbox],
      stateStorage,
      registry,
      deletedDataStorage: deleted as unknown as DeletedDataStorage,
    })
    await orchestrator.start()
    await orchestrator.syncOnce()
    expect(await googleFiles.hasFile(itemPath('marks', 'm1'))).toBe(true)
    expect(await dropboxFiles.hasFile(itemPath('marks', 'm1'))).toBe(false)
    expect(await stateStorage.getChannel('google-drive')).toMatchObject({
      channelId: 'google-drive',
      enabled: true,
      state: 'synced',
    })
    expect((await stateStorage.getChannel('google-drive'))?.cursor.rows['marks\0m1']).toEqual({ updatedAt: 1 })
    expect(orchestrator.state).toBe('synced')
  })

  it('keeps the old source when switching fails', async () => {
    const stateStorage = new MemoryFileSyncStateStorage()
    await stateStorage.setEnabled('google-drive', 'google-drive', true)
    const marks = new Map<string, StoredRow>([
      ['m1', { key: 'm1', payload: { markId: 'm1' }, updatedAt: 1, syncedAtByChannel: {} }],
    ])
    const registry = createRegistry({ marks })
    const deleted = new MemoryDeleted()
    const googleFiles = new MemoryFileStorage()
    const failing: IFileStorage = {
      hasFile: async () => false,
      downloadFile: async () => undefined,
      uploadFile: async () => {
        throw new Error('drive down')
      },
      deleteFile: async () => {},
    }
    const google = new FileSyncChannel('google-drive', 'google-drive', googleFiles, channelDeps(stateStorage, registry, deleted))
    const dropbox = new FileSyncChannel('dropbox', 'dropbox', failing, channelDeps(stateStorage, registry, deleted))
    const orchestrator = new SyncOrchestrator({
      channels: () => [google, dropbox],
      stateStorage,
      registry,
      deletedDataStorage: deleted as unknown as DeletedDataStorage,
    })
    await orchestrator.start()
    await orchestrator.syncOnce()
    await orchestrator.switchSource('dropbox')
    expect(await stateStorage.getChannel('google-drive')).toMatchObject({ enabled: true })
    expect(await stateStorage.getChannel('dropbox')).toMatchObject({
      enabled: false,
      state: 'exception',
      lastError: 'drive down',
    })
    expect(orchestrator.state).toBe('exception')
  })

  it('switches to the new source only after it syncs', async () => {
    const stateStorage = new MemoryFileSyncStateStorage()
    await stateStorage.setEnabled('google-drive', 'google-drive', true)
    const marks = new Map<string, StoredRow>([
      ['m1', { key: 'm1', payload: { markId: 'm1' }, updatedAt: 1, syncedAtByChannel: {} }],
    ])
    const registry = createRegistry({ marks })
    const deleted = new MemoryDeleted()
    const googleFiles = new MemoryFileStorage()
    const dropboxFiles = new MemoryFileStorage()
    const google = new FileSyncChannel('google-drive', 'google-drive', googleFiles, channelDeps(stateStorage, registry, deleted))
    const dropbox = new FileSyncChannel('dropbox', 'dropbox', dropboxFiles, channelDeps(stateStorage, registry, deleted))
    const orchestrator = new SyncOrchestrator({
      channels: () => [google, dropbox],
      stateStorage,
      registry,
      deletedDataStorage: deleted as unknown as DeletedDataStorage,
    })
    await orchestrator.start()
    await orchestrator.syncOnce()
    await orchestrator.switchSource('dropbox')
    expect(await dropboxFiles.hasFile(itemPath('marks', 'm1'))).toBe(true)
    expect(await stateStorage.getChannel('google-drive')).toMatchObject({ enabled: false })
    expect(await stateStorage.getChannel('dropbox')).toMatchObject({ enabled: true, state: 'synced' })
  })

  it('does not revive a local delete when pulling a live remote row', async () => {
    const files = new MemoryFileStorage()
    const sourceMarks = new Map<string, StoredRow>([
      ['m1', { key: 'm1', payload: { markId: 'm1' }, updatedAt: 1, syncedAtByChannel: {} }],
    ])
    await syncFileChannel({
      channelId: 'google-drive',
      ownerId: 'owner',
      files,
      stateStorage: new MemoryFileSyncStateStorage(),
      registry: createRegistry({ marks: sourceMarks }),
      deletedDataStorage,
    })

    const targetMarks = new Map<string, StoredRow>()
    const deleted = new MemoryDeleted()
    deleted.add('marks', 'm1')
    await syncFileChannel({
      channelId: 'google-drive',
      ownerId: 'owner',
      files,
      stateStorage: new MemoryFileSyncStateStorage(),
      registry: createRegistry({ marks: targetMarks }),
      deletedDataStorage: deleted as unknown as DeletedDataStorage,
    })
    expect(targetMarks.has('m1')).toBe(false)
    expect(await deleted.listKeys('marks')).toEqual([])
    const index = JSON.parse((await files.readText('metadata/marks/_index.json')) ?? '{}') as {
      entries?: { key: string; deleted?: boolean }[]
    }
    expect(index.entries).toEqual([{ key: 'm1', updatedAt: expect.any(Number), deleted: true }])
  })

  it('clears deleted-items after the current source pushes the delete', async () => {
    const stateStorage = new MemoryFileSyncStateStorage()
    await stateStorage.setEnabled('google-drive', 'google-drive', true)
    const marks = new Map<string, StoredRow>()
    const registry = createRegistry({ marks })
    const deleted = new MemoryDeleted()
    deleted.add('marks', 'm1')
    const googleFiles = new MemoryFileStorage()
    const google = new FileSyncChannel('google-drive', 'google-drive', googleFiles, channelDeps(stateStorage, registry, deleted))
    const orchestrator = new SyncOrchestrator({
      channels: () => [google],
      stateStorage,
      registry,
      deletedDataStorage: deleted as unknown as DeletedDataStorage,
    })
    await orchestrator.start()
    await orchestrator.syncOnce()
    const googleIndex = JSON.parse((await googleFiles.readText('metadata/marks/_index.json')) ?? '{}') as {
      entries?: { key: string; deleted?: boolean }[]
    }
    expect(googleIndex.entries).toEqual([{ key: 'm1', updatedAt: expect.any(Number), deleted: true }])
    expect(await deleted.listKeys('marks')).toEqual([])
  })

  it('runs the enabled source from the scheduler', async () => {
    const stateStorage = new MemoryFileSyncStateStorage()
    await stateStorage.setEnabled('google-drive', 'google-drive', true)
    const marks = new Map<string, StoredRow>([
      ['m1', { key: 'm1', payload: { markId: 'm1' }, updatedAt: 1, syncedAtByChannel: {} }],
    ])
    const registry = createRegistry({ marks })
    const deleted = new MemoryDeleted()
    const files = new MemoryFileStorage()
    const google = new FileSyncChannel('google-drive', 'google-drive', files, channelDeps(stateStorage, registry, deleted))
    const orchestrator = new SyncOrchestrator({
      channels: () => [google],
      stateStorage,
      registry,
      deletedDataStorage: deleted as unknown as DeletedDataStorage,
    })
    const scheduler = new SyncScheduler(orchestrator, 60_000)
    await orchestrator.initialize()
    scheduler.start()
    await vi.waitFor(async () => {
      expect(await files.hasFile(itemPath('marks', 'm1'))).toBe(true)
    })
    scheduler.stop()
  })

  it('writes resource json for a drive channel without an official file id', async () => {
    const drivers = createSyncTableDrivers({
      storage: {} as IStorage,
      bookResolver: {
        isIncluded: () => true,
        isIdIncluded: () => true,
      } as unknown as BookSyncResolver,
      getScope: () => 'all',
    })
    const resource = drivers.find((driver) => driver.name === TableNames.ResourceTableName)
    const payload = await resource?.toPayload('book-1', { simpleId: 'book-1', title: 'Netdisk book' }, 'google-drive')
    expect(payload).toMatchObject({ simpleId: 'book-1', title: 'Netdisk book' })
    expect(await resource?.toPayload('book-1', { simpleId: 'book-1', title: 'Netdisk book' }, 'official')).toBeNull()
  })
})

describe('createNetdiskRequest', () => {
  it('retries once after 401 with forceRefresh', async () => {
    const seen: string[] = []
    const refreshFlags: boolean[] = []
    vi.stubGlobal('fetch', async (_input: string, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get('Authorization') ?? ''
      seen.push(auth)
      if (auth !== 'Bearer fresh') {
        return new Response('expired', { status: 401 })
      }
      return new Response('ok', { status: 200 })
    })
    const request = createNetdiskRequest(
      new HttpClient(),
      authorizeBearer(async (forceRefresh) => {
        refreshFlags.push(forceRefresh)
        return forceRefresh ? 'fresh' : 'stale'
      }),
    )
    const response = await request('https://example.test/item')
    expect(response.status).toBe(200)
    expect(refreshFlags).toEqual([false, true])
    expect(seen).toEqual(['Bearer stale', 'Bearer fresh'])
    vi.unstubAllGlobals()
  })

  it('lets authorize rewrite the request URL', async () => {
    const seen: string[] = []
    vi.stubGlobal('fetch', async (input: string) => {
      seen.push(input)
      return new Response('ok', { status: 200 })
    })
    const request = createNetdiskRequest(
      new HttpClient(),
      authorizeBaidu(async () => 'baidu-token'),
    )
    const response = await request('https://pan.baidu.com/rest/2.0/xpan/file?method=list')
    expect(response.status).toBe(200)
    expect(seen).toEqual(['https://pan.baidu.com/rest/2.0/xpan/file?method=list&access_token=baidu-token'])
    vi.unstubAllGlobals()
  })

  it('writes Basic and Bearer headers from the helpers', async () => {
    const basic = await authorizeBasic('user', 'pass')(
      { input: 'https://example.test/dav' },
      { forceRefresh: false },
    )
    const bearer = await authorizeBearer(async () => 'drive-token')(
      { input: 'https://example.test/drive' },
      { forceRefresh: false },
    )
    expect(new Headers(basic.init?.headers).get('Authorization')).toBe(`Basic ${btoa('user:pass')}`)
    expect(new Headers(bearer.init?.headers).get('Authorization')).toBe('Bearer drive-token')
  })
})
