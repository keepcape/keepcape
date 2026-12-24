import type { IKVStorage } from '@/storage/IKVStorage'
import type { DataSearchOptions, StorageOrigin } from '@/storage/IStorage'
import type {
  ITranslateStorage,
  PagingTranslates,
  StoredTranslateMark,
} from '@/storage/ITranslateStorage'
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
 * Vue-aware {@link ITranslateStorage} decorator.
 * Unwraps reactive proxies, stamps local sync metadata, and emits table change events.
 */
export class VueTranslateStorage implements ITranslateStorage {
  constructor(
    private readonly storage: ITranslateStorage,
    private readonly kv: IKVStorage,
    private readonly options: VueStorageOptions = {},
  ) {}

  get = (ownerId: string, markId: string) => this.storage.get(ownerId, markId)

  put = async (ownerId: string, mark: StoredTranslateMark, from?: StorageOrigin) => {
    const payload = toStorageValue(mark)
    let resolvedOwnerId = ownerId
    if (from !== 'server') {
      await stampLocalSyncMeta(payload, this.options.owner)
      resolvedOwnerId = payload.ownerId ?? ownerId
      await clearSyncingData(this.kv, TableNames.TranslatesTableName, mark.markId)
    }
    await this.storage.put(resolvedOwnerId, payload, from)
    emitTableChange(
      this.options.events,
      TableNames.TranslatesTableName,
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
      TableNames.TranslatesTableName,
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

  search = (
    options: DataSearchOptions,
    simpleId?: string,
    url?: string,
  ): Promise<PagingTranslates> => this.storage.search(options, simpleId, url)
}
