export type SyncChannelKind =
  | 'official'
  | 'google-drive'
  | 'one-drive'
  | 'dropbox'
  | 'baidu'
  | 'aliyun-drive'
  | 'webdav'

export type SyncChannelId = string

/** Per-row watermark. A channel is dirty when updatedAt is newer than its synced stamp. */
export type ChannelSyncMeta = {
  updatedAt: number
  syncedAtByChannel: Record<SyncChannelId, number>
}

export const officialChannelId = 'official'

export const createChannelSyncMeta = (updatedAt = Date.now()): ChannelSyncMeta => ({
  updatedAt,
  syncedAtByChannel: {},
})

export const isChannelDirty = (meta: ChannelSyncMeta | undefined, channelId: SyncChannelId) => {
  if (!meta) {
    return true
  }
  const syncedAt = meta.syncedAtByChannel[channelId]
  return syncedAt === undefined || meta.updatedAt > syncedAt
}

export const markChannelSynced = (
  meta: ChannelSyncMeta,
  channelId: SyncChannelId,
  syncedAt = meta.updatedAt,
): ChannelSyncMeta => ({
  updatedAt: meta.updatedAt,
  syncedAtByChannel: {
    ...meta.syncedAtByChannel,
    [channelId]: syncedAt,
  },
})

export const touchChannelSyncMeta = (meta: ChannelSyncMeta | undefined, updatedAt = Date.now()): ChannelSyncMeta => ({
  updatedAt,
  syncedAtByChannel: { ...(meta?.syncedAtByChannel ?? {}) },
})
