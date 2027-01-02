import type { SyncState } from './syncState'
import type { SyncSourceId } from './sync-source/types'

export type IDataSynchronizer = {
  initialize: () => Promise<void>
  startIfEnabled: () => Promise<void>
  start: () => Promise<void>
  stop: () => Promise<void>
  dispose: () => Promise<void>
  holdSync: () => void
  releaseSync: () => Promise<void>
  onAppForeground: () => void
  switchSource: (source: SyncSourceId) => Promise<void>
  allowsSyncPlan: (user: unknown) => boolean
  readonly syncTables: string[]
  readonly state: SyncState
  readonly source: SyncSourceId
}
