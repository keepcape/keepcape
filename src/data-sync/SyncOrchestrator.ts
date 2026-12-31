import type { ISyncChannel } from './ISyncChannel'
import type { ISyncOrchestrator } from './ISyncOrchestrator'
import type { ISyncTableRegistry } from './ISyncTableRegistry'
import type { SyncRecordJson } from './syncRecordJson'
import type { SyncState } from './syncState'
import { createSyncRecordJson } from './syncRecordJson'

export type SyncOrchestratorDeps = {
  registry: ISyncTableRegistry
  channels: () => ISyncChannel[]
  ownerId: () => Promise<string>
  isEnabled: (channel: ISyncChannel) => Promise<boolean>
  applyPulled: (channel: ISyncChannel, records: SyncRecordJson[]) => Promise<void>
  listOutgoing: (channel: ISyncChannel, tableName: string) => Promise<SyncRecordJson[]>
  acknowledge: (channel: ISyncChannel, tableName: string, records: SyncRecordJson[]) => Promise<void>
}

/**
 * Runs enabled channels in order. Each channel pulls, then pushes table by table.
 * A failed table stays dirty; later tables and channels still run.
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
    this.currentState = 'syncing'
    let failed = false
    try {
      for (const channel of this.deps.channels()) {
        if (!(await this.deps.isEnabled(channel))) {
          continue
        }
        try {
          const pulled = await channel.pull()
          if (pulled.records.length > 0) {
            await this.deps.applyPulled(channel, pulled.records)
          }
          await channel.commitPull?.()
          for (const tableName of this.deps.registry.listNames()) {
            const outgoing = await this.deps.listOutgoing(channel, tableName)
            if (outgoing.length === 0) {
              continue
            }
            try {
              const pushed = await channel.pushTable(tableName, outgoing)
              await this.deps.acknowledge(channel, tableName, pushed.accepted)
            } catch {
              failed = true
            }
          }
        } catch {
          failed = true
        }
      }
      this.currentState = failed ? 'exception' : 'synced'
    } catch {
      this.currentState = 'exception'
    }
  }
}

export const tombstoneRecord = (tableName: string, key: string): SyncRecordJson =>
  createSyncRecordJson({ tableName, key, deleted: true })
