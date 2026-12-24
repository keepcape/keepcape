import type { MarkType } from '@/services/mark/types'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { DataSearchOptions, StorageOrigin } from '@/storage/IStorage'
import type { IMarkStorage, PagingMarks, StoredMark } from '@/storage/IMarkStorage'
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
 * Vue-aware {@link IMarkStorage} decorator.
 * Unwraps reactive proxies, stamps local sync metadata, and emits table change events.
 */
export class VueMarkStorage implements IMarkStorage {
  constructor(
    private readonly storage: IMarkStorage,
    private readonly kv: IKVStorage,
    private readonly options: VueStorageOptions = {},
  ) {}

  get = (ownerId: string, markId: string) => this.storage.get(ownerId, markId)

  put = async (ownerId: string, mark: StoredMark, from?: StorageOrigin) => {
    const payload = toStorageValue(mark)
    let resolvedOwnerId = ownerId
    if (from !== 'server') {
      await stampLocalSyncMeta(payload, this.options.owner)
      resolvedOwnerId = payload.ownerId ?? ownerId
      await clearSyncingData(this.kv, TableNames.MarksTableName, mark.markId)
    }
    await this.storage.put(resolvedOwnerId, payload, from)
    if (isProvisionalSimpleId(payload.simpleId)) {
      return
    }
    emitTableChange(this.options.events, TableNames.MarksTableName, 'set', { key: mark.markId, content: mark }, from)
  }

  delete = async (ownerId: string, markId: string, from?: StorageOrigin) => {
    const existing = await this.storage.get(ownerId, markId)
    await this.storage.delete(ownerId, markId, from)
    if (!existing || isProvisionalSimpleId(existing.simpleId)) {
      return
    }
    emitTableChange(
      this.options.events,
      TableNames.MarksTableName,
      'delete',
      deleteChangePayload(markId, existing),
      from,
    )
  }

  listByOwner = (ownerId: string) => this.storage.listByOwner(ownerId)

  listByResource = (ownerId: string, simpleId: string) =>
    this.storage.listByResource(ownerId, simpleId)

  listByResourceAndUrl = (ownerId: string, simpleId: string, url: string) =>
    this.storage.listByResourceAndUrl(ownerId, simpleId, url)

  listByType = (ownerId: string, type: MarkType) => this.storage.listByType(ownerId, type)

  search = (
    options: DataSearchOptions,
    simpleId?: string,
    url?: string,
    type?: MarkType,
  ): Promise<PagingMarks> => this.storage.search(options, simpleId, url, type)
}
