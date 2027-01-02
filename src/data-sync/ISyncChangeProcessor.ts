import type { SyncRecord } from './sync-source/types'

/**
 * Remote data-change transport. Official and drive implementations
 * move records; the synchronizer applies them locally.
 */
export type ISyncChangeProcessor = {
  pull: () => Promise<SyncRecord[]>
  push: (records: SyncRecord[]) => Promise<void>
}
