import type { SyncChannelKind } from './channelSyncMeta'
import type { SyncRecordJson } from './syncRecordJson'

export type SyncChannelPullResult = {
  records: SyncRecordJson[]
  more?: boolean
}

export type SyncChannelPushResult = {
  accepted: SyncRecordJson[]
}

/**
 * One remote. Official, each drive, and WebDAV implement the same surface.
 * pushTable writes one table at a time so a failed table stays dirty alone.
 */
export type ISyncChannel = {
  id: string
  kind: SyncChannelKind
  pull: () => Promise<SyncChannelPullResult>
  pushTable: (tableName: string, records: SyncRecordJson[]) => Promise<SyncChannelPushResult>
  commitPull?: () => Promise<void>
}
