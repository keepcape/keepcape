import type { Segment } from '@/ai/summary/types'
import type { StorageOrigin } from './IStorage'
import type { Syncable } from './SyncMeta'

export type StoredSegmentSummary = Syncable<
  Segment & {
    ownerId: string
    simpleId: string
    segmentId: string
  }
>

export type SegmentSummaryStatusFilter = {
  isFinished?: boolean
  isError?: boolean
}

/**
 * Query methods also include rows stored with empty `ownerId` so pre-login
 * summaries remain visible after sign-in. When the same segmentId exists under
 * both owners, the signed-in row wins.
 */
export type ISegmentSummaryStorage = {
  get: (
    ownerId: string,
    simpleId: string,
    segmentId: string,
  ) => Promise<StoredSegmentSummary | undefined>
  /** Persist one segment. `segment.simpleId` and `segment.id` are required. */
  put: (ownerId: string, segment: Segment, from?: StorageOrigin) => Promise<void>
  listByOwner: (ownerId: string) => Promise<StoredSegmentSummary[]>
  listByResource: (ownerId: string, simpleId: string) => Promise<StoredSegmentSummary[]>
  listByStatus: (
    ownerId: string,
    simpleId: string,
    status: SegmentSummaryStatusFilter,
  ) => Promise<StoredSegmentSummary[]>
  delete: (ownerId: string, simpleId: string, segmentId: string, from?: StorageOrigin) => Promise<void>
  /** Delete every row for one book under this owner (e.g. the book is removed). */
  deleteByResource: (ownerId: string, simpleId: string) => Promise<void>
}
