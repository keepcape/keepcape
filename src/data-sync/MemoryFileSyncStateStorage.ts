import type { SyncChannelKind } from './channelSyncMeta'
import {
  createFileSyncChannelState,
  type FileSyncChannelState,
  type IFileSyncStateStorage,
} from './IFileSyncStateStorage'

export class MemoryFileSyncStateStorage implements IFileSyncStateStorage {
  private readonly channels = new Map<string, FileSyncChannelState>()

  getChannel = async (channelId: string) => this.channels.get(channelId)

  listChannels = async () => [...this.channels.values()]

  setChannel = async (state: FileSyncChannelState) => {
    this.channels.set(state.channelId, {
      ...state,
      cursor: {
        tables: { ...state.cursor.tables },
        rows: { ...state.cursor.rows },
      },
    })
  }

  setEnabled = async (channelId: string, kind: SyncChannelKind, enabled: boolean) => {
    if (enabled) {
      for (const current of this.channels.values()) {
        if (current.channelId !== channelId && current.enabled) {
          this.channels.set(current.channelId, { ...current, enabled: false })
        }
      }
    }
    const existing = this.channels.get(channelId) ?? createFileSyncChannelState(channelId, kind, enabled)
    this.channels.set(channelId, { ...existing, kind, enabled })
  }
}
