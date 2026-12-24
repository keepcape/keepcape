import type { Progress } from '@foxycape/core/kernal'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { StorageOrigin } from '@/storage/IStorage'
import type { IReadingProgressStore } from '@/storage/IReadingProgressStore'
import type { SyncMeta } from '@/storage/SyncMeta'
import { TableNames } from '@/storage/TableNames'
import { isProvisionalSimpleId } from '@/resource'
import {
  clearSyncingData,
  deleteChangePayload,
  emitTableChange,
  stampLocalSyncMeta,
  toStorageValue,
  type VueStorageOptions,
} from './vueStorageShared'

/**
 * Vue-aware {@link IReadingProgressStore} decorator.
 * Unwraps reactive proxies, stamps local sync metadata, and emits table change events.
 */
export class VueReadingProgressStorage implements IReadingProgressStore {
  constructor(
    private readonly storage: IReadingProgressStore,
    private readonly kv: IKVStorage,
    private readonly options: VueStorageOptions = {},
  ) {}

  get = (ownerId: string, simpleId: string) => this.storage.get(ownerId, simpleId)

  save = async (ownerId: string, simpleId: string, progress: Progress, from?: StorageOrigin) => {
    const payload = toStorageValue({ ...progress }) as Progress & SyncMeta
    let resolvedOwnerId = ownerId
    if (from !== 'server') {
      await stampLocalSyncMeta(payload, this.options.owner)
      resolvedOwnerId = payload.ownerId ?? ownerId
      await clearSyncingData(this.kv, TableNames.ReadingProgressTableName, simpleId)
    }
    await this.storage.save(resolvedOwnerId, simpleId, payload, from)
    if (isProvisionalSimpleId(simpleId)) {
      return
    }
    emitTableChange(
      this.options.events,
      TableNames.ReadingProgressTableName,
      'set',
      { key: simpleId, content: progress },
      from,
    )
  }

  delete = async (ownerId: string, simpleId: string, from?: StorageOrigin) => {
    const existing = await this.storage.get(ownerId, simpleId)
    await this.storage.delete(ownerId, simpleId, from)
    if (!existing || isProvisionalSimpleId(simpleId)) {
      return
    }
    emitTableChange(
      this.options.events,
      TableNames.ReadingProgressTableName,
      'delete',
      deleteChangePayload(simpleId, existing),
      from,
    )
  }

  listByOwner = (ownerId: string) => this.storage.listByOwner(ownerId)
}
