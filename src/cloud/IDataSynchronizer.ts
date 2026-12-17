import type { IDisposable } from '@foxycape/core/kernal'

export type SyncState = 'unstart' | 'syncing' | 'synced' | 'stopped' | 'exception'

export type IDataSynchronizer = IDisposable & {
  initialize: () => Promise<void>
  /** Start sync after the shelf has finished loading. No-ops when sync is off. */
  startIfEnabled: () => Promise<void>
  start: () => Promise<void>
  stop: () => Promise<void>
  /** Resume the listen stream and pull once after the app returns to the foreground. */
  onAppForeground: () => void
  /** Defer event-driven sync until `releaseSync`. */
  holdSync: () => void
  /** Wait for in-flight tombstones, then sync once. */
  releaseSync: () => Promise<void>
  /** Whether this account's plan may use cloud sync. The enable switch is separate. */
  allowsSyncPlan: (user: unknown) => boolean
  /** Remove official copies. No-ops when none of the rows have a remote id. */
  revokeOfficialFiles: (resources: readonly { remoteResourceId?: string }[]) => Promise<void>
  readonly syncTables: string[]
  readonly state: SyncState
}
