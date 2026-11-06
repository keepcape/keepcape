export type ObjectBackendKind = 'official' | 'netdisk'

/** Persistable account-level object store. Netdisk platforms are reserved for later. */
export type StorageBackendId = 'official'

export const asStorageBackendId = (value: unknown): StorageBackendId =>
  value === 'official' ? value : 'official'

export const buildJsonObjectPath = (tableName: string, key: string) =>
  `KeepcapeSync/json/${tableName}/${encodeURIComponent(key)}.json`
