import type { SyncState } from './syncState'

/**
 * Runs enabled channels one after another, and each channel table by table.
 * Official storage is optional. Drive-only and WebDAV-only setups are valid.
 */
export type ISyncOrchestrator = {
  initialize: () => Promise<void>
  start: () => Promise<void>
  stop: () => Promise<void>
  holdSync: () => void
  releaseSync: () => Promise<void>
  syncOnce: () => Promise<void>
  onAppForeground: () => void
  readonly channelIds: string[]
  readonly state: SyncState
}
