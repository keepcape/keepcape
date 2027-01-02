import type { Resource } from '@/resource'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { IResourceStorage } from '@/storage/IResourceStorage'
import type { StorageOrigin } from '@/storage/IStorage'
import {
  clearSyncingData,
  deleteChangePayload,
  emitTableChange,
  stampLocalSyncMeta,
  toStorageValue,
  type VueStorageOptions,
} from './vueStorageShared'
import { resourceLocalKey } from '@/cloud/resourceSyncKey'
import { TableNames } from '@/storage/TableNames'

/**
 * Vue-aware {@link IResourceStorage} decorator.
 * Unwraps reactive proxies, stamps local sync metadata, and emits table change events.
 */
export class VueResourceStorage implements IResourceStorage {
  constructor(
    private readonly storage: IResourceStorage,
    private readonly kv: IKVStorage,
    private readonly options: VueStorageOptions = {},
  ) {}

  add = async (ownerId: string, resource: Resource, from?: StorageOrigin) => {
    const payload = toStorageValue(resource)
    if (from !== 'server') {
      await stampLocalSyncMeta(payload, this.options.owner)
    }
    const saved = await this.storage.add(payload.ownerId || ownerId, payload, from)
    const key = resourceLocalKey(saved) ?? ''
    if (key) {
      emitTableChange(
        this.options.events,
        TableNames.ResourceTableName,
        'set',
        { key, content: saved },
        from,
      )
    }
    return saved
  }

  get = (ownerId: string, id: number) => this.storage.get(ownerId, id)

  getBySimpleId = (ownerId: string, simpleId: string) =>
    this.storage.getBySimpleId(ownerId, simpleId)

  getByResourceId = (ownerId: string, resourceId: string) =>
    this.storage.getByResourceId(ownerId, resourceId)

  list = (ownerId: string) => this.storage.list(ownerId)

  update = async (ownerId: string, resource: Resource, from?: StorageOrigin) => {
    const payload = toStorageValue(resource)
    if (from !== 'server') {
      await stampLocalSyncMeta(payload, this.options.owner)
      // Only sync writes these paths. A stale local copy must not restore or drop them.
      delete payload.filePath
      delete payload.coverPath
      await clearSyncingData(
        this.kv,
        TableNames.ResourceTableName,
        resourceLocalKey(payload) ?? '',
      )
    }
    await this.storage.update(ownerId, payload, from)
    const key = resourceLocalKey(payload) ?? ''
    if (!key) {
      return
    }
    emitTableChange(
      this.options.events,
      TableNames.ResourceTableName,
      'set',
      { key, content: payload },
      from,
    )
  }

  delete = async (ownerId: string, id: number, from?: StorageOrigin) => {
    const existing = await this.storage.get(ownerId, id)
    await this.storage.delete(ownerId, id, from)
    const key = resourceLocalKey(existing) ?? ''
    if (!key) {
      return
    }
    emitTableChange(
      this.options.events,
      TableNames.ResourceTableName,
      'delete',
      deleteChangePayload(key, existing, existing),
      from,
    )
  }
}
