import type { Table } from 'dexie'
import type { IKVStorage } from '../IKVStorage'
import type { StorageOrigin } from '../IStorage'

type KvRow = {
  tableName: string
  key: string
  data: unknown
}

type KvTableSource = () => Table<KvRow, [string, string]> | undefined

/**
 * IndexedDB {@link IKVStorage} on the shared Dexie `kv` object store.
 * Logical tables are encoded as `tableName` on each row.
 */
export class KVStorage implements IKVStorage {
  constructor(private readonly getTable: KvTableSource) {}

  get = async <T>(tableName: string, key: string): Promise<T> => {
    const table = this.getTable()
    const normalizedTable = this.formatTableName(tableName)
    const normalizedKey = this.formatKey(key)
    if (!table || !normalizedTable || !normalizedKey) {
      return this.emptyValue<T>()
    }

    const row = await table.get([normalizedTable, normalizedKey])
    if (row?.data === undefined) {
      return this.emptyValue<T>()
    }
    return row.data as T
  }

  find = async <T>(
    tableName: string,
    predicate: (value: T, key: string, index: number) => boolean,
  ): Promise<T> => {
    const table = this.getTable()
    const normalizedTable = this.formatTableName(tableName)
    if (!table || !normalizedTable) {
      return this.emptyValue<T>()
    }

    let index = 0
    let found: T | undefined
    await table
      .where('tableName')
      .equals(normalizedTable)
      .until(() => found !== undefined)
      .each((row) => {
        if (predicate(row.data as T, row.key, index)) {
          found = row.data as T
        }
        index += 1
      })
    return found !== undefined ? found : this.emptyValue<T>()
  }

  filter = async <T>(
    tableName: string,
    predicate: (value: T, key: string, index: number) => boolean,
  ): Promise<T[]> => {
    const rows = await this.listRows(tableName)
    const items: T[] = []
    let index = 0
    for (const row of rows) {
      if (predicate(row.data as T, row.key, index)) {
        items.push(row.data as T)
      }
      index += 1
    }
    return items
  }

  getAll = async <T>(tableName: string): Promise<Map<string, T>> => {
    const rows = await this.listRows(tableName)
    const map = new Map<string, T>()
    for (const row of rows) {
      map.set(row.key, row.data as T)
    }
    return map
  }

  set = async <T>(
    tableName: string,
    key: string,
    content: T,
    _from?: StorageOrigin,
  ): Promise<void> => {
    const table = this.getTable()
    const normalizedTable = this.formatTableName(tableName)
    const normalizedKey = this.formatKey(key)
    if (!table || !normalizedTable || !normalizedKey || normalizedKey === 'undefined') {
      return
    }

    await table.put({
      tableName: normalizedTable,
      key: normalizedKey,
      data: content,
    })
  }

  delete = async (tableName: string, key: string, _from?: StorageOrigin): Promise<void> => {
    const table = this.getTable()
    const normalizedTable = this.formatTableName(tableName)
    const normalizedKey = this.formatKey(key)
    if (!table || !normalizedTable || !normalizedKey) {
      return
    }
    await table.delete([normalizedTable, normalizedKey])
  }

  count = async (tableName: string): Promise<number> => {
    const table = this.getTable()
    const normalizedTable = this.formatTableName(tableName)
    if (!table || !normalizedTable) {
      return 0
    }
    return table.where('tableName').equals(normalizedTable).count()
  }

  dropTable = async (tableName: string): Promise<void> => {
    const table = this.getTable()
    const normalizedTable = this.formatTableName(tableName)
    if (!table || !normalizedTable) {
      return
    }
    await table.where('tableName').equals(normalizedTable).delete()
  }

  getTableNames = async (): Promise<string[]> => {
    const table = this.getTable()
    if (!table) {
      return []
    }
    const names = await table.orderBy('tableName').uniqueKeys()
    return names.map((name) => String(name))
  }

  private listRows = async (tableName: string): Promise<KvRow[]> => {
    const table = this.getTable()
    const normalizedTable = this.formatTableName(tableName)
    if (!table || !normalizedTable) {
      return []
    }
    return table.where('tableName').equals(normalizedTable).toArray()
  }

  private emptyValue = <T>(): T => null as T

  private formatTableName = (tableName: string): string | undefined => {
    if (tableName == null || tableName === '' || tableName === 'undefined') {
      return undefined
    }
    return String(tableName).toLowerCase()
  }

  private formatKey = (key: string): string | undefined => {
    if (typeof key === 'number') {
      return String(key)
    }
    if (key == null || key === 'undefined') {
      return undefined
    }
    return key
  }
}
