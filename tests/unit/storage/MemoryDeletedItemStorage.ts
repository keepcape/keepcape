import type { DeletedItemRow, IDeletedItemStorage } from '@/storage/IDeletedItemStorage'
import { formatOwnerId } from '@/storage/ownerQuery'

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

const rowId = (ownerId: string, tableName: string, key: string) => `${ownerId}\0${tableName}\0${key}`

export class MemoryDeletedItemStorage implements IDeletedItemStorage {
  private readonly rows = new Map<string, DeletedItemRow>()

  add = async (ownerId: string, tableName: string, keys: string[], deletedAt: number): Promise<void> => {
    const normalizedTable = formatTableName(tableName)
    const at = Number.isFinite(deletedAt) ? deletedAt : Date.now()
    if (!normalizedTable) {
      return
    }
    const owner = formatOwnerId(ownerId)
    for (const key of keys) {
      const normalizedKey = formatKey(key)
      if (!normalizedKey) {
        continue
      }
      const row: DeletedItemRow = {
        ownerId: owner,
        tableName: normalizedTable,
        key: normalizedKey,
        deletedAt: at,
      }
      this.rows.set(rowId(owner, normalizedTable, normalizedKey), row)
    }
  }

  remove = async (ownerId: string, tableName: string, keys: string[]): Promise<void> => {
    const normalizedTable = formatTableName(tableName)
    if (!normalizedTable) {
      return
    }
    const owner = formatOwnerId(ownerId)
    for (const key of keys) {
      const normalizedKey = formatKey(key)
      if (!normalizedKey) {
        continue
      }
      this.rows.delete(rowId(owner, normalizedTable, normalizedKey))
    }
  }

  listKeys = async (ownerId: string, tableName: string): Promise<string[]> => {
    const normalizedTable = formatTableName(tableName)
    if (!normalizedTable) {
      return []
    }
    const owner = formatOwnerId(ownerId)
    return [...this.rows.values()]
      .filter((row) => row.ownerId === owner && row.tableName === normalizedTable)
      .map((row) => row.key)
  }

  listTableNames = async (ownerId: string): Promise<string[]> => {
    const owner = formatOwnerId(ownerId)
    return [
      ...new Set(
        [...this.rows.values()].filter((row) => row.ownerId === owner).map((row) => row.tableName),
      ),
    ]
  }

  getRow = (ownerId: string, tableName: string, key: string): DeletedItemRow | undefined => {
    const normalizedTable = formatTableName(tableName)
    const normalizedKey = formatKey(key)
    if (!normalizedTable || !normalizedKey) {
      return undefined
    }
    return this.rows.get(rowId(formatOwnerId(ownerId), normalizedTable, normalizedKey))
  }
}
