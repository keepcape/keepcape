import type { SyncChannelKind } from './channelSyncMeta'
import type { SyncState } from './syncState'

export type FileSyncCursor = {
  tables: Record<string, { revisedAt: number }>
  rows: Record<string, { updatedAt: number }>
}

export type FileSyncChannelState = {
  channelId: string
  kind: SyncChannelKind
  enabled: boolean
  state: SyncState
  lastSyncedAt?: number
  lastError?: string
  cursor: FileSyncCursor
}

export type IFileSyncStateStorage = {
  getChannel: (channelId: string) => Promise<FileSyncChannelState | undefined>
  listChannels: () => Promise<FileSyncChannelState[]>
  setChannel: (state: FileSyncChannelState) => Promise<void>
  setEnabled: (channelId: string, kind: SyncChannelKind, enabled: boolean) => Promise<void>
}

export const emptyFileSyncCursor = (): FileSyncCursor => ({
  tables: {},
  rows: {},
})

export const createFileSyncChannelState = (
  channelId: string,
  kind: SyncChannelKind,
  enabled = false,
): FileSyncChannelState => ({
  channelId,
  kind,
  enabled,
  state: 'unstart',
  cursor: emptyFileSyncCursor(),
})
