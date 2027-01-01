import type { DeletedDataStorage } from '@/cloud/DeletedDataStorage'
import type { IFileStorage } from './sync-source'
import type { SyncChannelKind } from './channelSyncMeta'
import type { IFileSyncStateStorage } from './IFileSyncStateStorage'
import type { ISyncTableRegistry } from './ISyncTableRegistry'
import { syncFileChannel } from './fileChannelSync'

export type FileSyncChannelDeps = {
  ownerId: string
  stateStorage: IFileSyncStateStorage
  registry: ISyncTableRegistry
  deletedDataStorage: DeletedDataStorage
}

/** One netdisk or WebDAV remote. Bytes live on {@link IFileStorage}. */
export class FileSyncChannel {
  constructor(
    readonly id: string,
    readonly kind: SyncChannelKind,
    readonly files: IFileStorage,
    private readonly deps: FileSyncChannelDeps,
  ) {}

  sync = async () => {
    await syncFileChannel({
      channelId: this.id,
      kind: this.kind,
      ownerId: this.deps.ownerId,
      files: this.files,
      stateStorage: this.deps.stateStorage,
      registry: this.deps.registry,
      deletedDataStorage: this.deps.deletedDataStorage,
    })
  }
}
