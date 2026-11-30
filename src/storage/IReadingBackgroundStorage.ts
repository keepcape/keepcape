import type { StorageOrigin } from './IStorage'
import type { Syncable } from './SyncMeta'

export type ReadingBackground = {
  simpleId: string
  synopsis: string
  background: string
  errorCount: number
  updatedAt: number
}

export type StoredReadingBackground = Syncable<ReadingBackground>

/**
 * One row per book. Queries also include rows stored with empty `ownerId`
 * so a background written before login is still found after sign-in.
 */
export type IReadingBackgroundStorage = {
  get: (ownerId: string, simpleId: string) => Promise<StoredReadingBackground | undefined>
  save: (ownerId: string, row: ReadingBackground, from?: StorageOrigin) => Promise<void>
  delete: (ownerId: string, simpleId: string, from?: StorageOrigin) => Promise<void>
  listByOwner: (ownerId: string) => Promise<StoredReadingBackground[]>
}
