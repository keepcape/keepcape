import type { IKVStorage } from '@/storage/IKVStorage'
import type { StorageOrigin } from '@/storage/IStorage'
import { TableNames } from '@/storage/TableNames'
import { isProvisionalSimpleId } from '@/resource'
import {
  clearSyncingData,
  deleteChangePayload,
  emitTableChange,
  isSyncableRecord,
  stampLocalSyncMeta,
  toStorageValue,
  type VueStorageOptions,
} from './vueStorageShared'

/**
 * Vue-aware {@link IKVStorage} decorator.
 * Unwraps reactive proxies, stamps local sync metadata, and emits table change events.
 */
export class VueKVStorage implements IKVStorage {
  constructor(
    private readonly storage: IKVStorage,
    private readonly options: VueStorageOptions = {},
  ) {}

  get = <T>(tableName: string, key: string) => this.storage.get<T>(tableName, key)

  find = <T>(
    tableName: string,
    predicate: (value: T, key: string, index: number) => boolean,
  ) => this.storage.find<T>(tableName, predicate)

  filter = <T>(
    tableName: string,
    predicate: (value: T, key: string, index: number) => boolean,
  ) => this.storage.filter<T>(tableName, predicate)

  getAll = <T>(tableName: string) => this.storage.getAll<T>(tableName)

  set = async <T>(
    tableName: string,
    key: string,
    content: T,
    from?: StorageOrigin,
  ) => {
    const payload = toStorageValue(content)
    if (from !== 'server' && isSyncableRecord(payload)) {
      await stampLocalSyncMeta(payload, this.options.owner)
      await clearSyncingData(this.storage, tableName, key)
    }
    await this.storage.set(tableName, key, payload, from)
    if (tableName.toLowerCase() === TableNames.ResourceSettingsTableName && isProvisionalSimpleId(key)) {
      return
    }
    emitTableChange(this.options.events, tableName, 'set', { key, content }, from)
  }

  count = (tableName: string) => this.storage.count(tableName)

  delete = async (tableName: string, key: string, from?: StorageOrigin) => {
    const existing = await this.storage.get(tableName, key)
    await this.storage.delete(tableName, key, from)
    if (existing == null) {
      return
    }
    if (tableName.toLowerCase() === TableNames.ResourceSettingsTableName && isProvisionalSimpleId(key)) {
      return
    }
    const resource =
      tableName.toLowerCase() === TableNames.ResourceTableName ? existing : undefined
    emitTableChange(
      this.options.events,
      tableName,
      'delete',
      deleteChangePayload(key, existing, resource),
      from,
    )
  }

  dropTable = (tableName: string) => this.storage.dropTable(tableName)

  getTableNames = () => this.storage.getTableNames()
}
