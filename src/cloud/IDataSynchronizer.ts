import type { IDisposable } from '@foxycape/core/kernal'

export type SyncState = 'unstart' | 'syncing' | 'synced' | 'stopped' | 'exception'

export type IDataSynchronizer = IDisposable & {
  initialize: () => Promise<void>
  /** Start sync after the shelf has finished loading. No-ops when sync is off. */
  startIfEnabled: () => Promise<void>
  start: () => Promise<void>
  stop: () => Promise<void>
  /** Defer event-driven sync until `releaseSync`. */
  holdSync: () => void
  /** Wait for in-flight tombstones, then sync once. */
  releaseSync: () => Promise<void>
  readonly syncTables: string[]
  readonly state: SyncState
}
