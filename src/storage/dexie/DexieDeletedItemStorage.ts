import Dexie, { type Table } from 'dexie'
import type { DeletedItemRow, IDeletedItemStorage } from '../IDeletedItemStorage'
import { formatOwnerId } from '../ownerQuery'

type DeletedItemsTableSource = () => Table<DeletedItemRow, [string, string, string]> | undefined

const formatTableName = (tableName: string | undefined): string | undefined => {
  if (tableName == null || tableName === '' || tableName === 'undefined') {
    return undefined
  }
  const normalized = String(tableName).trim().toLowerCase()
  if (!normalized || normalized === 'undefined') {
    return undefined
  }
  return normalized
}

const formatKey = (key: string | undefined): string | undefined => {
  if (key == null || key === '' || key === 'undefined') {
    return undefined
  }
  return String(key)
}

/**
 * IndexedDB {@link IDeletedItemStorage} on the local Dexie `deleted-items` object store.
 * Local only: rows are not cloud-synced. `ownerId` is `''` when omitted.
 */
export class DexieDeletedItemStorage implements IDeletedItemStorage {
  constructor(private readonly getTable: DeletedItemsTableSource) {}

  add = async (
    ownerId: string,
    tableName: string,
    keys: string[],
    deletedAt: number,
  ): Promise<void> => {
    const table = this.getTable()
    const normalizedTable = formatTableName(tableName)
    const at = Number.isFinite(deletedAt) ? deletedAt : Date.now()
    if (!table || !normalizedTable || keys.length === 0) {
      return
    }
    const owner = formatOwnerId(ownerId)
    const rows = new Map<string, DeletedItemRow>()
    for (const key of keys) {
      const normalizedKey = formatKey(key)
      if (!normalizedKey) {
        continue
      }
      rows.set(normalizedKey, {
        ownerId: owner,
        tableName: normalizedTable,
        key: normalizedKey,
        deletedAt: at,
      })
    }
    if (rows.size === 0) {
      return
    }
    await table.bulkPut([...rows.values()])
  }

  remove = async (ownerId: string, tableName: string, keys: string[]): Promise<void> => {
    const table = this.getTable()
    const normalizedTable = formatTableName(tableName)
    if (!table || !normalizedTable || keys.length === 0) {
      return
    }
    const owner = formatOwnerId(ownerId)
    const primaryKeys = [
      ...new Set(
        keys
          .map((key) => formatKey(key))
          .filter((key): key is string => key != null),
      ),
    ].map((key) => [owner, normalizedTable, key] as [string, string, string])
    if (primaryKeys.length === 0) {
      return
    }
    await table.bulkDelete(primaryKeys)
  }

  listKeys = async (ownerId: string, tableName: string): Promise<string[]> => {
    const table = this.getTable()
    const normalizedTable = formatTableName(tableName)
    if (!table || !normalizedTable) {
      return []
    }
    const rows = await table
      .where('[ownerId+tableName]')
      .equals([formatOwnerId(ownerId), normalizedTable])
      .toArray()
    return rows.map((row) => row.key)
  }

  listTableNames = async (ownerId: string): Promise<string[]> => {
    const table = this.getTable()
    if (!table) {
      return []
    }
    const owner = formatOwnerId(ownerId)
    const rows = await table
      .where('[ownerId+tableName]')
      .between([owner, Dexie.minKey], [owner, Dexie.maxKey])
      .toArray()
    return [...new Set(rows.map((row) => row.tableName))]
  }
}
