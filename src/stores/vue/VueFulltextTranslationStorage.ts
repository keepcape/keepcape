import type { IKVStorage } from '@/storage/IKVStorage'
import type { StorageOrigin } from '@/storage/IStorage'
import type {
  IFulltextTranslationStorage,
  StoredFulltextTranslation,
} from '@/storage/IFulltextTranslationStorage'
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
 * Vue-aware {@link IFulltextTranslationStorage} decorator.
 * Unwraps reactive proxies, stamps local sync metadata, and emits table change events.
 */
export class VueFulltextTranslationStorage implements IFulltextTranslationStorage {
  constructor(
    private readonly storage: IFulltextTranslationStorage,
    private readonly kv: IKVStorage,
    private readonly options: VueStorageOptions = {},
  ) {}

  get = (ownerId: string, cacheKey: string) => this.storage.get(ownerId, cacheKey)

  put = async (ownerId: string, row: StoredFulltextTranslation, from?: StorageOrigin) => {
    const payload = toStorageValue(row)
    let resolvedOwnerId = ownerId
    if (from !== 'server') {
      await stampLocalSyncMeta(payload, this.options.owner)
      resolvedOwnerId = payload.ownerId ?? ownerId
      await clearSyncingData(this.kv, TableNames.FulltextTranslationsTableName, row.cacheKey)
    }
    await this.storage.put(resolvedOwnerId, payload, from)
    emitTableChange(
      this.options.events,
      TableNames.FulltextTranslationsTableName,
      'set',
      { key: row.cacheKey, content: row },
      from,
    )
  }

  delete = async (ownerId: string, cacheKey: string, from?: StorageOrigin) => {
    const existing = await this.storage.get(ownerId, cacheKey)
    await this.storage.delete(ownerId, cacheKey, from)
    emitTableChange(
      this.options.events,
      TableNames.FulltextTranslationsTableName,
      'delete',
      deleteChangePayload(cacheKey, existing),
      from,
    )
  }

  listByOwner = (ownerId: string) => this.storage.listByOwner(ownerId)

  listByResource = (ownerId: string, simpleId: string) =>
    this.storage.listByResource(ownerId, simpleId)

  listByResourceAndUrl = (ownerId: string, simpleId: string, docUrl: string) =>
    this.storage.listByResourceAndUrl(ownerId, simpleId, docUrl)

  listByResourceAndLanguage = (ownerId: string, simpleId: string, to: string) =>
    this.storage.listByResourceAndLanguage(ownerId, simpleId, to)

  listByResourceAndType = (ownerId: string, simpleId: string, type: string) =>
    this.storage.listByResourceAndType(ownerId, simpleId, type)

  listByResourceAndContentType = (ownerId: string, simpleId: string, contentType: string) =>
    this.storage.listByResourceAndContentType(ownerId, simpleId, contentType)
}
