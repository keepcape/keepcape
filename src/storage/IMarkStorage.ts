import type { Mark } from '@/services/mark/Mark'
import type { MarkType } from '@/services/mark/types'
import type { DataSearchOptions, StorageOrigin } from './IStorage'
import type { Syncable } from './SyncMeta'

export type StoredMark = Syncable<Mark>

export interface PagingMarks {
  marks: StoredMark[]
  total: number
}

/**
 * Query methods also include rows stored with empty `ownerId` so pre-login
 * marks remain visible after sign-in. When the same markId exists under both
 * owners, the signed-in row wins.
 */
export interface IMarkStorage {
  get: (ownerId: string, markId: string) => Promise<StoredMark | undefined>
  /** Persist a mark. Pass `serverTime` on {@link StoredMark} to stamp a successful sync. */
  put: (ownerId: string, mark: StoredMark, from?: StorageOrigin) => Promise<void>
  delete: (ownerId: string, markId: string, from?: StorageOrigin) => Promise<void>
  listByOwner: (ownerId: string) => Promise<StoredMark[]>
  listByResource: (ownerId: string, simpleId: string) => Promise<StoredMark[]>
  listByResourceAndUrl: (ownerId: string, simpleId: string, url: string) => Promise<StoredMark[]>
  listByType: (ownerId: string, type: MarkType) => Promise<StoredMark[]>
  search: (
    options: DataSearchOptions,
    simpleId?: string,
    url?: string,
    type?: MarkType,
  ) => Promise<PagingMarks>
}
