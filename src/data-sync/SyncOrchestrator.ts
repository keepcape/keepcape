import type { DeletedDataStorage } from '@/cloud/DeletedDataStorage'
import {
  createFileSyncChannelState,
  type IFileSyncStateStorage,
} from './IFileSyncStateStorage'
import type { FileSyncChannel } from './FileSyncChannel'
import type { ISyncOrchestrator } from './ISyncOrchestrator'
import type { ISyncTableRegistry } from './ISyncTableRegistry'
import type { SyncState } from './syncState'

export type SyncOrchestratorDeps = {
  channels: () => FileSyncChannel[]
  stateStorage: IFileSyncStateStorage
  registry: ISyncTableRegistry
  deletedDataStorage: DeletedDataStorage
}

/**
 * Runs the single enabled file channel.
 * Drive-only and WebDAV-only setups are valid.
 */
export class SyncOrchestrator implements ISyncOrchestrator {
  private currentState: SyncState = 'unstart'
  private holdCount = 0
  private stopped = true

  constructor(private readonly deps: SyncOrchestratorDeps) {}

  get channelIds() {
    return this.deps.channels().map((channel) => channel.id)
  }

  get state() {
    return this.currentState
  }

  initialize = async () => {
    this.currentState = 'unstart'
  }

  start = async () => {
    this.stopped = false
  }

  stop = async () => {
    this.stopped = true
    this.currentState = 'stopped'
  }

  holdSync = () => {
    this.holdCount += 1
  }

  releaseSync = async () => {
    this.holdCount = Math.max(0, this.holdCount - 1)
    if (this.holdCount === 0 && !this.stopped) {
      await this.syncOnce()
    }
  }

  onAppForeground = () => {
    if (!this.stopped) {
      void this.syncOnce()
    }
  }

  syncOnce = async () => {
    if (this.stopped || this.holdCount > 0 || this.currentState === 'syncing') {
      return
    }
    const channel = await this.enabledChannel()
    if (!channel) {
      this.currentState = 'synced'
      return
    }
    await this.runChannel(channel)
  }

  switchSource = async (nextChannelId: string) => {
    const next = this.deps.channels().find((channel) => channel.id === nextChannelId)
    if (!next) {
      return
    }
    const current = await this.enabledChannel()
    if (current?.id === next.id) {
      await this.syncOnce()
      return
    }
    this.holdSync()
    try {
      await this.runChannel(next)
      if (this.currentState === 'exception') {
        await this.writeEnabled(next, false)
        if (current) {
          await this.writeEnabled(current, true)
        }
        return
      }
      if (current) {
        await this.writeEnabled(current, false)
      }
      await this.writeEnabled(next, true)
    } finally {
      this.holdCount = Math.max(0, this.holdCount - 1)
    }
  }

  private enabledChannel = async () => {
    for (const channel of this.deps.channels()) {
      const state = await this.deps.stateStorage.getChannel(channel.id)
      if (state?.enabled) {
        return channel
      }
    }
    return undefined
  }

  private writeEnabled = async (channel: FileSyncChannel, enabled: boolean) => {
    await this.deps.stateStorage.setEnabled(channel.id, channel.kind, enabled)
  }

  private runChannel = async (channel: FileSyncChannel) => {
    this.currentState = 'syncing'
    const previous = (await this.deps.stateStorage.getChannel(channel.id))
      ?? createFileSyncChannelState(channel.id, channel.kind, false)
    await this.deps.stateStorage.setChannel({
      ...previous,
      kind: channel.kind,
      state: 'syncing',
    })
    try {
      await channel.sync()
      const current = (await this.deps.stateStorage.getChannel(channel.id)) ?? previous
      await this.deps.stateStorage.setChannel({
        ...current,
        kind: channel.kind,
        state: 'synced',
        lastSyncedAt: Date.now(),
        lastError: undefined,
      })
      this.currentState = 'synced'
    } catch (error) {
      const current = (await this.deps.stateStorage.getChannel(channel.id)) ?? previous
      await this.deps.stateStorage.setChannel({
        ...current,
        kind: channel.kind,
        state: 'exception',
        lastError: error instanceof Error ? error.message : String(error),
      })
      this.currentState = 'exception'
    }
  }
}
