import type { IDisposable } from '@foxycape/core/kernal'

export type SyncState = 'unstart' | 'syncing' | 'synced' | 'stopped' | 'exception'

export type IDataSynchronizer = IDisposable & {
  initialize: () => Promise<void>
  start: () => Promise<void>
  stop: () => Promise<void>
  readonly syncTables: string[]
  readonly state: SyncState
}
