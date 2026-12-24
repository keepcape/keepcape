import type { IKVStorage } from '@/storage/IKVStorage'
import type { IReadingBackgroundStorage, ReadingBackground } from '@/storage/IReadingBackgroundStorage'
import type { StorageOrigin } from '@/storage/IStorage'
import type { SyncMeta } from '@/storage/SyncMeta'
import { isProvisionalSimpleId } from '@/resource'
import { TableNames } from '@/storage/TableNames'
import {
  clearSyncingData,
  deleteChangePayload,
  emitTableChange,
  stampLocalSyncMeta,
  toStorageValue,
  type VueStorageOptions,
} from './vueStorageShared'

/** Stamps sync metadata and emits table changes for reading-background rows. */
export class VueReadingBackgroundStorage implements IReadingBackgroundStorage {
  constructor(
    private readonly storage: IReadingBackgroundStorage,
    private readonly kv: IKVStorage,
    private readonly options: VueStorageOptions = {},
  ) {}

  get = (ownerId: string, simpleId: string) => this.storage.get(ownerId, simpleId)

  save = async (ownerId: string, row: ReadingBackground, from?: StorageOrigin) => {
    const payload = toStorageValue({ ...row }) as ReadingBackground & SyncMeta
    let resolvedOwnerId = ownerId
    if (from !== 'server') {
      await stampLocalSyncMeta(payload, this.options.owner)
      resolvedOwnerId = payload.ownerId ?? ownerId
      await clearSyncingData(this.kv, TableNames.ReadingContextsTableName, row.simpleId)
    }
    await this.storage.save(resolvedOwnerId, payload, from)
    if (isProvisionalSimpleId(row.simpleId)) {
      return
    }
    emitTableChange(
      this.options.events,
      TableNames.ReadingContextsTableName,
      'set',
      { key: row.simpleId, content: row },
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
      TableNames.ReadingContextsTableName,
      'delete',
      deleteChangePayload(simpleId, existing),
      from,
    )
  }

  listByOwner = (ownerId: string) => this.storage.listByOwner(ownerId)
}
