import type { StorageOrigin } from './IStorage'

export interface IKVStorage {
  get: <T>(tableName: string, key: string) => Promise<T>
  find: <T>(
    tableName: string,
    predicate: (value: T, key: string, index: number) => boolean,
  ) => Promise<T>
  filter: <T>(
    tableName: string,
    predicate: (value: T, key: string, index: number) => boolean,
  ) => Promise<T[]>
  getAll: <T>(tableName: string) => Promise<Map<string, T>>
  set: <T>(tableName: string, key: string, content: T, from?: StorageOrigin) => Promise<void>
  count: (tableName: string) => Promise<number>
  delete: (tableName: string, key: string, from?: StorageOrigin) => Promise<void>
  dropTable: (tableName: string) => Promise<void>
  getTableNames: () => Promise<string[]>
}
