import type { LookupMark } from '@/fulltext-translate/unstuck/lookupMark'
import type { StorageOrigin } from './IStorage'
import type { Syncable } from './SyncMeta'

export type StoredLookupMark = Syncable<LookupMark>

/**
 * Query methods also include rows stored with empty `ownerId` so pre-login
 * lookups remain visible after sign-in. When the same markId exists under
 * both owners, the signed-in row wins.
 */
export type ILookupStorage = {
  get: (ownerId: string, markId: string) => Promise<StoredLookupMark | undefined>
  put: (ownerId: string, mark: StoredLookupMark, from?: StorageOrigin) => Promise<void>
  delete: (ownerId: string, markId: string, from?: StorageOrigin) => Promise<void>
  listByOwner: (ownerId: string) => Promise<StoredLookupMark[]>
  listByResource: (ownerId: string, simpleId: string) => Promise<StoredLookupMark[]>
}
