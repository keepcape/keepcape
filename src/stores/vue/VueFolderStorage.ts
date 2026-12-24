import type { BookshelfFolder } from '@/bookshelf/types'
import type { IFolderStorage } from '@/storage/IFolderStorage'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { StorageOrigin } from '@/storage/IStorage'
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
 * Vue-aware {@link IFolderStorage} decorator.
 * Unwraps reactive proxies, stamps local sync metadata, and emits table change events.
 */
export class VueFolderStorage implements IFolderStorage {
  constructor(
    private readonly storage: IFolderStorage,
    private readonly kv: IKVStorage,
    private readonly options: VueStorageOptions = {},
  ) {}

  add = async (
    ownerId: string,
    folder: Omit<BookshelfFolder, 'id' | 'ownerId'> & { id?: string },
  ) => {
    const payload = toStorageValue({ ...folder }) as BookshelfFolder
    await stampLocalSyncMeta(payload, this.options.owner)
    const saved = await this.storage.add(payload.ownerId || ownerId, payload)
    emitTableChange(this.options.events, TableNames.FolderTableName, 'set', {
      key: saved.id,
      content: saved,
    })
    return saved
  }

  get = (ownerId: string, id: string) => this.storage.get(ownerId, id)

  list = (ownerId: string) => this.storage.list(ownerId)

  listByParent = (ownerId: string, parentId: string | null) =>
    this.storage.listByParent(ownerId, parentId)

  update = async (ownerId: string, folder: BookshelfFolder, from?: StorageOrigin) => {
    const payload = toStorageValue(folder)
    if (from !== 'server') {
      await stampLocalSyncMeta(payload, this.options.owner)
      await clearSyncingData(this.kv, TableNames.FolderTableName, payload.id)
    }
    await this.storage.update(ownerId, payload, from)
    emitTableChange(
      this.options.events,
      TableNames.FolderTableName,
      'set',
      { key: payload.id, content: payload },
      from,
    )
  }

  delete = async (ownerId: string, id: string, from?: StorageOrigin) => {
    const existing = await this.storage.get(ownerId, id)
    await this.storage.delete(ownerId, id, from)
    emitTableChange(
      this.options.events,
      TableNames.FolderTableName,
      'delete',
      deleteChangePayload(id, existing),
      from,
    )
  }
}
