import { describe, expect, it, vi } from 'vitest'
import { packRecords, unpackRecords } from '@/data-sync/packRecords'
import {
  createSyncRecordJson,
  parseSyncRecordJson,
  stringifySyncRecordJson,
} from '@/data-sync/syncRecordJson'
import { MemoryFileStorage } from '@/data-sync/MemoryFileStorage'
import { itemPath, packIndexPath } from '@/data-sync/syncPaths'
import { HttpClient } from '@foxycape/core/kernal/network/HttpClient'
import { createNetdiskRequest } from '@/data-sync/sync-source/create-netdisk-request'
import { authorizeBaidu, authorizeBasic, authorizeBearer } from '@/data-sync/sync-source/authorize-http'
import { syncFileChannel } from '@/data-sync/fileChannelSync'
import type { ISyncTableRegistry } from '@/data-sync/ISyncTableRegistry'
import type { DeletedDataStorage } from '@/cloud/DeletedDataStorage'
import type { IKVStorage } from '@/storage/IKVStorage'

class MemoryKV {
  private readonly tables = new Map<string, Map<string, unknown>>()

  async get<T>(tableName: string, key: string) {
    return this.tables.get(tableName)?.get(key) as T
  }

  async set<T>(tableName: string, key: string, content: T) {
    let table = this.tables.get(tableName)
    if (!table) {
      table = new Map()
      this.tables.set(tableName, table)
    }
    table.set(key, content)
  }
}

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

describe('packRecords', () => {
  it('round-trips records through the app zip helper', async () => {
    const records = [
      { table: 'marks', key: 'm1', payload: { markId: 'm1' }, updatedAt: 1, deleted: false },
    ]
    expect(await unpackRecords(await packRecords(records))).toEqual(records)
  })
})

describe('syncFileChannel', () => {
  it('writes one dirty row as json and packs a larger table batch', async () => {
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
      kv: new MemoryKV() as unknown as IKVStorage,
      registry: createRegistry({ marks, readingprogress: progress }),
      deletedDataStorage,
    })
    expect(await files.hasFile(itemPath('marks', 'm1'))).toBe(true)
    expect(await files.hasFile(itemPath('readingprogress', 'p1'))).toBe(false)
    const packIndex = JSON.parse((await files.readText(packIndexPath('readingprogress'))) ?? '{}') as {
      packs?: { path: string }[]
    }
    expect(packIndex.packs).toHaveLength(1)
    expect(await files.hasFile(packIndex.packs?.[0]?.path ?? '')).toBe(true)
  })

  it('lets a new device pull item json and packed rows', async () => {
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
      kv: new MemoryKV() as unknown as IKVStorage,
      registry: createRegistry({ marks: sourceMarks, readingprogress: sourceProgress }),
      deletedDataStorage,
    })

    const targetMarks = new Map<string, StoredRow>()
    const targetProgress = new Map<string, StoredRow>()
    await syncFileChannel({
      channelId: 'google-drive',
      ownerId: 'owner',
      files,
      kv: new MemoryKV() as unknown as IKVStorage,
      registry: createRegistry({ marks: targetMarks, readingprogress: targetProgress }),
      deletedDataStorage,
    })
    expect(targetMarks.get('m1')?.payload).toEqual({ markId: 'm1' })
    expect([...targetProgress.keys()].sort()).toEqual(['p1', 'p2', 'p3', 'p4'])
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
