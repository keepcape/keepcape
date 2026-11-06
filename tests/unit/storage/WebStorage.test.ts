import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { WebStorage } from '@/storage/WebStorage'
import type { DataStorageOptions } from '@/storage/IStorage'
import { describeStorageContract } from './storageContract'

let dbSeq = 0

const MIN_PAYLOAD_BYTES = 300
const MAX_PAYLOAD_BYTES = 1024
const BULK_INSERT_COUNT = 10_000
const MIXED_SEED_COUNT = 3_000
const MIXED_ROUND_COUNT = 2_000

const createWebStorage = (options?: DataStorageOptions) => {
  dbSeq += 1
  return new WebStorage({
    ...options,
    dbName: options?.dbName ?? `webstorage-test-${dbSeq}`,
  })
}

const payloadByteSizeAt = (index: number, total: number) => {
  if (total <= 1) {
    return MIN_PAYLOAD_BYTES
  }
  return MIN_PAYLOAD_BYTES + Math.round(
    (index / (total - 1)) * (MAX_PAYLOAD_BYTES - MIN_PAYLOAD_BYTES),
  )
}

const createSizedPayload = (index: number, byteSize: number) => {
  const make = (body: string) => ({ id: index, body })
  const emptySize = JSON.stringify(make('')).length
  return make('x'.repeat(Math.max(0, byteSize - emptySize)))
}

const percentile = (values: number[], ratio: number) => {
  if (values.length === 0) {
    return 0
  }
  const sorted = [...values].sort((a, b) => a - b)
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil(ratio * sorted.length) - 1))
  return sorted[rank]
}

const formatMs = (ms: number) => `${ms.toFixed(3)}ms`

describeStorageContract('WebStorage', () => createWebStorage())

describe('WebStorage', () => {
  const opened: WebStorage[] = []

  const create = (options?: DataStorageOptions) => {
    const instance = createWebStorage(options)
    opened.push(instance)
    return instance
  }

  afterEach(async () => {
    const instances = opened.splice(0)
    await Promise.all(instances.map(async (instance) => {
      try {
        await instance.dropDb()
      } catch {
        // ignore
      }
      try {
        await instance.dispose()
      } catch {
        // ignore
      }
    }))
  })

  it('uses the default database name when none is provided', () => {
    const instance = new WebStorage()
    opened.push(instance)
    expect(instance.dbName).toBe('keepcape')
  })

  it('does not mutate the caller options object', () => {
    const options: DataStorageOptions = {
      dbName: `webstorage-options-${++dbSeq}`,
    }
    const originalDbName = options.dbName
    const instance = create(options)
    expect(options.dbName).toBe(originalDbName)
    expect(instance.dbName).toBe(options.dbName)
  })

  it('persists dates through IndexedDB', async () => {
    const storage = create()
    const openedAt = new Date('2026-08-19T01:02:03.000Z')
    await storage.kv.set('meta', 'openedAt', openedAt)
    const loaded = await storage.kv.get<Date>('meta', 'openedAt')
    expect(loaded).toBeInstanceOf(Date)
    expect(loaded?.toISOString()).toBe(openedAt.toISOString())
  })

  it('does not leak in-place mutations into later gets', async () => {
    const storage = create()
    await storage.kv.set('books', 'id-1', { n: 1 })
    const loaded = await storage.kv.get<{ n: number }>('books', 'id-1')
    expect(loaded).toEqual({ n: 1 })
    loaded.n = 2
    const reloaded = await storage.kv.get<{ n: number }>('books', 'id-1')
    expect(reloaded).toEqual({ n: 1 })
    expect(reloaded).not.toBe(loaded)
  })

  it('persists in-place mutations when set is called', async () => {
    const storage = create()
    await storage.kv.set('books', 'id-1', { n: 1 })
    const loaded = await storage.kv.get<{ n: number }>('books', 'id-1')
    loaded.n = 2
    await storage.kv.set('books', 'id-1', loaded)
    await expect(storage.kv.get('books', 'id-1')).resolves.toEqual({ n: 2 })
  })

  it('does not return values after dropTable', async () => {
    const storage = create()
    await storage.kv.set('books', 'id-1', 'cached')
    await expect(storage.kv.get('books', 'id-1')).resolves.toBe('cached')
    await storage.kv.dropTable('books')
    await expect(storage.kv.get('books', 'id-1')).resolves.toBeNull()
  })

  it('allows writing again after dropDb', async () => {
    const storage = create()
    await storage.kv.set('books', 'id-1', 'old')
    await storage.dropDb()
    await storage.kv.set('books', 'id-1', 'new')
    await expect(storage.kv.get('books', 'id-1')).resolves.toBe('new')
  })

  it('returns empty results after dispose', async () => {
    const storage = create()
    await storage.kv.set('books', 'id-1', 'v')
    await storage.dispose()
    await expect(storage.kv.get('books', 'id-1')).resolves.toBeNull()
    await storage.kv.set('books', 'id-1', 'again')
    await expect(storage.kv.get('books', 'id-1')).resolves.toBeNull()
    await expect(storage.kv.getAll('books')).resolves.toEqual(new Map())
    await expect(storage.kv.filter('books', () => true)).resolves.toEqual([])
    await expect(storage.kv.count('books')).resolves.toBe(0)
  })

  it('does not let a concurrent get restore a deleted value', async () => {
    const storage = create()
    await storage.kv.set('books', 'id-1', 'keep')
    await Promise.all([
      storage.kv.get('books', 'id-1'),
      storage.kv.delete('books', 'id-1'),
    ])
    await expect(storage.kv.get('books', 'id-1')).resolves.toBeNull()
  })

  //npx vitest run tests/unit/storage/WebStorage.test.ts -t "performance" --disableConsoleIntercept
  describe('performance', () => {
    it('inserts 10000 records of 300B-1KB and reports total and average time', async () => {
      const storage = create()
      const table = 'perf-bulk'
      const firstPayload = createSizedPayload(0, payloadByteSizeAt(0, BULK_INSERT_COUNT))
      const lastPayload = createSizedPayload(
        BULK_INSERT_COUNT - 1,
        payloadByteSizeAt(BULK_INSERT_COUNT - 1, BULK_INSERT_COUNT),
      )
      expect(JSON.stringify(firstPayload).length).toBe(MIN_PAYLOAD_BYTES)
      expect(JSON.stringify(lastPayload).length).toBe(MAX_PAYLOAD_BYTES)

      const startedAt = performance.now()
      for (let index = 0; index < BULK_INSERT_COUNT; index += 1) {
        const payload = createSizedPayload(index, payloadByteSizeAt(index, BULK_INSERT_COUNT))
        await storage.kv.set(table, `item-${index}`, payload)
      }
      const totalMs = performance.now() - startedAt
      const averageMs = totalMs / BULK_INSERT_COUNT

      expect(await storage.kv.count(table)).toBe(BULK_INSERT_COUNT)
      await expect(storage.kv.get(table, 'item-0')).resolves.toEqual(firstPayload)
      await expect(storage.kv.get(table, `item-${BULK_INSERT_COUNT - 1}`)).resolves.toEqual(lastPayload)

      console.info(
        `[WebStorage perf] bulk insert ${BULK_INSERT_COUNT} records (300B-1KB): `
        + `total ${formatMs(totalMs)}, average ${formatMs(averageMs)} per record`,
      )
    }, 180_000)

    it('measures get latency while alternating set, delete, and get', async () => {
      const storage = create()
      const table = 'perf-mixed'
      const queryDurations: number[] = []

      for (let index = 0; index < MIXED_SEED_COUNT; index += 1) {
        const payload = createSizedPayload(index, payloadByteSizeAt(index, MIXED_SEED_COUNT))
        await storage.kv.set(table, `seed-${index}`, payload)
      }

      for (let round = 0; round < MIXED_ROUND_COUNT; round += 1) {
        const writePayload = createSizedPayload(
          MIXED_SEED_COUNT + round,
          payloadByteSizeAt(round, MIXED_ROUND_COUNT),
        )
        await storage.kv.set(table, `mix-${round}`, writePayload)

        const queryKey = `seed-${round % MIXED_SEED_COUNT}`
        const queryStartedAt = performance.now()
        const found = await storage.kv.get<{ id: number, body: string }>(table, queryKey)
        queryDurations.push(performance.now() - queryStartedAt)
        expect(found?.id).toBe(round % MIXED_SEED_COUNT)

        await storage.kv.delete(table, `mix-${round}`)
      }

      const totalQueryMs = queryDurations.reduce((sum, duration) => sum + duration, 0)
      const averageQueryMs = totalQueryMs / queryDurations.length
      const minQueryMs = Math.min(...queryDurations)
      const maxQueryMs = Math.max(...queryDurations)

      expect(await storage.kv.count(table)).toBe(MIXED_SEED_COUNT)
      expect(queryDurations).toHaveLength(MIXED_ROUND_COUNT)

      console.info(
        `[WebStorage perf] mixed set/delete/get x${MIXED_ROUND_COUNT} `
        + `(seed ${MIXED_SEED_COUNT}): query one record average ${formatMs(averageQueryMs)}, `
        + `min ${formatMs(minQueryMs)}, p50 ${formatMs(percentile(queryDurations, 0.5))}, `
        + `p95 ${formatMs(percentile(queryDurations, 0.95))}, `
        + `p99 ${formatMs(percentile(queryDurations, 0.99))}, max ${formatMs(maxQueryMs)}`,
      )
    }, 180_000)
  })
})
