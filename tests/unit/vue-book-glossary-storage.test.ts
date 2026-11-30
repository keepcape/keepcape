import { describe, expect, it } from 'vitest'
import type { IEventEmitter } from '@foxycape/core/kernal'
import { VueBookGlossaryStorage } from '@/stores/vue/VueBookGlossaryStorage'
import { TableNames } from '@/stores/TableNames'
import type { BookGlossary } from '@/fulltext-translate/glossary'
import type { IBookGlossaryStorage, StoredBookGlossary } from '@/storage/IBookGlossaryStorage'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { SyncMeta } from '@/storage/SyncMeta'

const glossary = (
  simpleId: string,
  to: string,
  extra: Partial<BookGlossary & SyncMeta> = {},
): BookGlossary & SyncMeta => ({
  simpleId,
  to,
  revision: 1,
  extracted: true,
  entries: [{ id: 'e1', source: 'Harry', target: '哈利', locked: true }],
  ...extra,
})

const createKv = (seed: Array<BookGlossary & SyncMeta> = []): IKVStorage => {
  const rows = new Map<string, unknown>()
  for (const item of seed) {
    rows.set(`${item.simpleId}:${item.to}`, item)
  }
  return {
    get: async <T>(_tableName: string, key: string) => rows.get(key) as T | undefined,
    find: async () => undefined,
    filter: async () => [],
    getAll: async () => rows as Map<string, never>,
    set: async (_tableName: string, key: string, content: unknown) => {
      rows.set(key, content)
    },
    count: async () => rows.size,
    delete: async (_tableName: string, key: string) => {
      rows.delete(key)
    },
    dropTable: async () => undefined,
    getTableNames: async () => [],
  }
}

const createEntity = () => {
  const rows = new Map<string, StoredBookGlossary>()
  const keyOf = (simpleId: string, to: string) => `${simpleId}:${to}`
  const entity: IBookGlossaryStorage = {
    get: async (_ownerId, simpleId, to) => rows.get(keyOf(simpleId, to)),
    save: async (ownerId, row) => {
      rows.set(keyOf(row.simpleId, row.to), { ...row, ownerId })
    },
    delete: async (_ownerId, simpleId, to) => {
      rows.delete(keyOf(simpleId, to))
    },
    deleteByResource: async (_ownerId, simpleId) => {
      for (const key of [...rows.keys()]) {
        if (key.startsWith(`${simpleId}:`)) {
          rows.delete(key)
        }
      }
    },
    listByOwner: async () => [...rows.values()],
    listByResource: async (_ownerId, simpleId) =>
      [...rows.values()].filter((row) => row.simpleId === simpleId),
  }
  return { entity, rows }
}

const createStorage = (
  entity: IBookGlossaryStorage,
  rawKv: IKVStorage,
  events: string[],
) => {
  const emittingKv = createKv()
  emittingKv.delete = async (tableName: string) => {
    if (tableName === TableNames.BookGlossaryTableName) {
      events.push('emitting-delete')
    }
  }
  return new VueBookGlossaryStorage(entity, rawKv, emittingKv, {
    events: {
      emit: (_name, tableName, action) => {
        events.push(`${tableName}:${action}`)
      },
    } as unknown as IEventEmitter,
    account: { getOwnerId: async () => 'user-1' },
  })
}

describe('VueBookGlossaryStorage', () => {
  it('copies a legacy kv row into the entity table without a table event', async () => {
    const events: string[] = []
    const { entity, rows } = createEntity()
    const rawKv = createKv([glossary('simple-a', 'zh-CN')])
    const storage = createStorage(entity, rawKv, events)

    const loaded = await storage.get('user-1', 'simple-a', 'zh-CN')

    expect(loaded?.simpleId).toBe('simple-a')
    expect(loaded?.entries[0]?.target).toBe('哈利')
    expect(loaded?.serverTime).toBeNull()
    expect(rows.size).toBe(1)
    expect(await rawKv.get(TableNames.BookGlossaryTableName, 'simple-a:zh-CN')).toBeUndefined()
    expect(events).toEqual([])
  })

  it('lists legacy rows so a sync push can see them', async () => {
    const events: string[] = []
    const { entity } = createEntity()
    const rawKv = createKv([glossary('simple-a', 'zh-CN'), glossary('simple-b', 'en')])
    const storage = createStorage(entity, rawKv, events)

    const listed = await storage.listByOwner('user-1')

    expect(listed.map((row) => `${row.simpleId}:${row.to}`).sort()).toEqual(['simple-a:zh-CN', 'simple-b:en'])
    expect(await rawKv.getAll(TableNames.BookGlossaryTableName)).toEqual(new Map())
    expect(events).toEqual([])
  })

  it('keeps a dirty kv glossary when the entity row came from the server', async () => {
    const events: string[] = []
    const { entity } = createEntity()
    await entity.save('user-1', {
      ...glossary('simple-a', 'zh-CN', { revision: 4, entries: [] }),
      serverTime: '2026-01-01T00:00:00.000Z',
      ownerId: 'user-1',
    })
    const rawKv = createKv([glossary('simple-a', 'zh-CN', { revision: 2 })])
    const storage = createStorage(entity, rawKv, events)

    const loaded = await storage.get('user-1', 'simple-a', 'zh-CN')

    expect(loaded?.entries[0]?.target).toBe('哈利')
    expect(loaded?.serverTime).toBeNull()
    expect(await rawKv.get(TableNames.BookGlossaryTableName, 'simple-a:zh-CN')).toBeUndefined()
    expect(events).toEqual([])
  })

  it('drops a synced kv row when the entity row is already present', async () => {
    const events: string[] = []
    const { entity } = createEntity()
    await entity.save('user-1', {
      ...glossary('simple-a', 'zh-CN', {
        revision: 3,
        entries: [{ id: 'e1', source: 'Harry', target: '哈利波特', locked: true }],
      }),
      ownerId: 'user-1',
    })
    const rawKv = createKv([
      glossary('simple-a', 'zh-CN', { revision: 1, serverTime: '2026-01-01T00:00:00.000Z' }),
    ])
    const storage = createStorage(entity, rawKv, events)

    const loaded = await storage.get('user-1', 'simple-a', 'zh-CN')

    expect(loaded?.entries[0]?.target).toBe('哈利波特')
    expect(await rawKv.get(TableNames.BookGlossaryTableName, 'simple-a:zh-CN')).toBeUndefined()
    expect(events).toEqual([])
  })

  it('removes the kv row on delete so a later read cannot restore it', async () => {
    const events: string[] = []
    const { entity } = createEntity()
    await entity.save('user-1', { ...glossary('simple-a', 'zh-CN'), ownerId: 'user-1' })
    const rawKv = createKv([glossary('simple-a', 'zh-CN', { revision: 9 })])
    const storage = createStorage(entity, rawKv, events)

    await storage.delete('user-1', 'simple-a', 'zh-CN')
    const loaded = await storage.get('user-1', 'simple-a', 'zh-CN')

    expect(loaded).toBeUndefined()
    expect(await rawKv.get(TableNames.BookGlossaryTableName, 'simple-a:zh-CN')).toBeUndefined()
    expect(events).toEqual([`${TableNames.BookGlossaryTableName}:delete`])
    expect(events).not.toContain('emitting-delete')
  })
})
