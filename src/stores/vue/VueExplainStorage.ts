import type { IKVStorage } from '@/storage/IKVStorage'
import type { StorageOrigin } from '@/storage/IStorage'
import type { IExplainStorage, StoredExplainMark } from '@/storage/IExplainStorage'
import { TableNames } from '@/storage/TableNames'
import {
  clearSyncingData,
  deleteChangePayload,
  emitTableChange,
  stampLocalSyncMeta,
  toStorageValue,
  type VueStorageOptions,
} from './vueStorageShared'

/**
 * Vue-aware {@link IExplainStorage} decorator.
 * Unwraps reactive proxies, stamps local sync metadata, and emits table change events.
 */
export class VueExplainStorage implements IExplainStorage {
  constructor(
    private readonly storage: IExplainStorage,
    private readonly kv: IKVStorage,
    private readonly options: VueStorageOptions = {},
  ) {}

  get = (ownerId: string, markId: string) => this.storage.get(ownerId, markId)

  put = async (ownerId: string, mark: StoredExplainMark, from?: StorageOrigin) => {
    const payload = toStorageValue(mark)
    let resolvedOwnerId = ownerId
    if (from !== 'server') {
      await stampLocalSyncMeta(payload, this.options.owner)
      resolvedOwnerId = payload.ownerId ?? ownerId
      await clearSyncingData(this.kv, TableNames.ExplainsTableName, mark.markId)
    }
    await this.storage.put(resolvedOwnerId, payload, from)
    emitTableChange(
      this.options.events,
      TableNames.ExplainsTableName,
      'set',
      { key: mark.markId, content: mark },
      from,
    )
  }

  delete = async (ownerId: string, markId: string, from?: StorageOrigin) => {
    const existing = await this.storage.get(ownerId, markId)
    await this.storage.delete(ownerId, markId, from)
    emitTableChange(
      this.options.events,
      TableNames.ExplainsTableName,
      'delete',
      deleteChangePayload(markId, existing),
      from,
    )
  }

  listByOwner = (ownerId: string) => this.storage.listByOwner(ownerId)

  listByResource = (ownerId: string, simpleId: string) =>
    this.storage.listByResource(ownerId, simpleId)
}
