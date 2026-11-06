import type { Progress } from '@foxycape/core/kernal'
import type { StorageOrigin } from './IStorage'
import type { Syncable } from './SyncMeta'

export type StoredReadingProgress = Syncable<Progress> & {
  simpleId: string
}

/**
 * Query methods also include rows stored with empty `ownerId` so pre-login
 * progress remains visible after sign-in. When the same simpleId exists under
 * both owners, the signed-in row wins.
 */
export type IReadingProgressStore = {
  get: (ownerId: string, simpleId: string) => Promise<StoredReadingProgress | undefined>
  save: (
    ownerId: string,
    simpleId: string,
    progress: Progress,
    from?: StorageOrigin,
  ) => Promise<void>
  delete: (ownerId: string, simpleId: string, from?: StorageOrigin) => Promise<void>
  listByOwner: (ownerId: string) => Promise<StoredReadingProgress[]>
}
