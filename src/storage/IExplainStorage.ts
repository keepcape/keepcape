import type { ExplainMark } from '@/fulltext-translate/unstuck/explainMark'
import type { StorageOrigin } from './IStorage'
import type { Syncable } from './SyncMeta'

export type StoredExplainMark = Syncable<ExplainMark>

/**
 * Query methods also include rows stored with empty `ownerId` so pre-login
 * explains remain visible after sign-in. When the same markId exists under
 * both owners, the signed-in row wins.
 */
export type IExplainStorage = {
  get: (ownerId: string, markId: string) => Promise<StoredExplainMark | undefined>
  put: (ownerId: string, mark: StoredExplainMark, from?: StorageOrigin) => Promise<void>
  delete: (ownerId: string, markId: string, from?: StorageOrigin) => Promise<void>
  listByOwner: (ownerId: string) => Promise<StoredExplainMark[]>
  listByResource: (ownerId: string, simpleId: string) => Promise<StoredExplainMark[]>
}
