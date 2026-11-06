import type { DataSearchOptions, StorageOrigin } from './IStorage'
import type { Syncable } from './SyncMeta'
import type { TranslateMark } from '@/services/translator/TranslateMark'

export type StoredTranslateMark = Syncable<TranslateMark>

export interface PagingTranslates {
  marks: StoredTranslateMark[]
  total: number
}

/**
 * Query methods also include rows stored with empty `ownerId` so pre-login
 * translates remain visible after sign-in. When the same markId exists under
 * both owners, the signed-in row wins.
 */
export interface ITranslateStorage {
  get: (ownerId: string, markId: string) => Promise<StoredTranslateMark | undefined>
  /** Persist a translate mark. Pass `serverTime` on {@link StoredTranslateMark} to stamp a successful sync. */
  put: (ownerId: string, mark: StoredTranslateMark, from?: StorageOrigin) => Promise<void>
  delete: (ownerId: string, markId: string, from?: StorageOrigin) => Promise<void>
  listByOwner: (ownerId: string) => Promise<StoredTranslateMark[]>
  listByResource: (ownerId: string, simpleId: string) => Promise<StoredTranslateMark[]>
  listByResourceAndUrl: (
    ownerId: string,
    simpleId: string,
    url: string,
  ) => Promise<StoredTranslateMark[]>
  search: (
    options: DataSearchOptions,
    simpleId?: string,
    url?: string,
  ) => Promise<PagingTranslates>
}
