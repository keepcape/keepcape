import { webcrypto } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { MAIN_SHELF_ID } from '@/bookshelf/types'
import { testArgonParams } from '@/crypto/types'
import type { IKVStorage } from '@/storage/IKVStorage'
import { VAULT_TABLE, VaultRepository } from '@/vault/VaultRepository'

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true })
}

const PASSWORD = 'correct-horse'
const WRONG_PASSWORD = 'wrong-password'
const PATTERN = '0-1-2-5'
const WRONG_PATTERN = '8-7-6-3'

const createMemoryKv = (): IKVStorage => {
  const tables = new Map<string, Map<string, unknown>>()
  const tableOf = (tableName: string) => {
    const existing = tables.get(tableName)
    if (existing) {
      return existing
    }
    const created = new Map<string, unknown>()
    tables.set(tableName, created)
    return created
  }
  return {
    get: async <T>(tableName: string, key: string) => (tableOf(tableName).get(key) as T) ?? (null as T),
    find: async () => null as never,
    filter: async () => [],
    getAll: async <T>(tableName: string) => tableOf(tableName) as Map<string, T>,
    set: async (tableName, key, content) => {
      tableOf(tableName).set(key, content)
    },
    count: async (tableName) => tableOf(tableName).size,
    delete: async (tableName, key) => {
      tableOf(tableName).delete(key)
    },
    dropTable: async (tableName) => {
      tables.delete(tableName)
    },
    getTableNames: async () => [...tables.keys()],
  }
}

describe('VaultRepository', () => {
  it('unlocks a new vault with the data password and the daily pattern', async () => {
    const kv = createMemoryKv()
    const repository = new VaultRepository(kv, testArgonParams)
    const created = await repository.createVault(PASSWORD)
    await repository.saveDailyPattern(PATTERN, created.dekBytes)

    const byPassword = await repository.unlockWithPassword(PASSWORD)
    const byPattern = await repository.unlockWithDailyPattern(PATTERN)
    const state = await repository.load()

    expect(byPassword.dekBytes).toEqual(created.dekBytes)
    expect(byPattern.dekBytes).toEqual(created.dekBytes)
    expect(state.meta).toBeTruthy()
    expect(state.dailyWrap).toBeTruthy()
    expect(state.dailyShelfId).toBe(MAIN_SHELF_ID)
    expect(await kv.get(VAULT_TABLE, 'meta')).toBeTruthy()
  })

  it('rejects a wrong pattern or a wrong data password', async () => {
    const kv = createMemoryKv()
    const repository = new VaultRepository(kv, testArgonParams)
    const created = await repository.createVault(PASSWORD)
    await repository.saveDailyPattern(PATTERN, created.dekBytes)

    await expect(repository.unlockWithDailyPattern(WRONG_PATTERN)).rejects.toThrow('INVALID_PASSWORD')
    await expect(repository.unlockWithPassword(WRONG_PASSWORD)).rejects.toThrow('INVALID_PASSWORD')
  })
})
