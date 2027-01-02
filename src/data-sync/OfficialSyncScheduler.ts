import type { IAccount } from '@/account'
import { SyncPullSchedule, type SyncListenClient } from '@/cloud/SyncPullSchedule'
import type { ISyncScheduler } from './ISyncScheduler'

export type OfficialSyncSchedulerDeps = {
  run: () => Promise<void>
  apiClient: SyncListenClient
  account: IAccount
  isStopped: () => boolean
  isSyncing: () => boolean
  needsRetry: () => boolean
}

/** Official SSE or 15s poller. The injected run performs one sync. */
export class OfficialSyncScheduler implements ISyncScheduler {
  private readonly schedule: SyncPullSchedule

  constructor(private readonly deps: OfficialSyncSchedulerDeps) {
    this.schedule = new SyncPullSchedule({
      apiClient: deps.apiClient,
      run: () => this.deps.run(),
      isStopped: () => this.deps.isStopped(),
      isSyncing: () => this.deps.isSyncing(),
      needsRetry: () => this.deps.needsRetry(),
    })
  }

  start = () => {
    void this.boot()
  }

  private boot = async () => {
    try {
      const token = (await this.deps.account.getUser())?.accessToken ?? ''
      this.schedule.start(token)
    } catch {
      this.schedule.start('')
    }
  }

  stop = () => {
    this.schedule.stop()
  }

  runNow = async () => {
    await this.schedule.runNow()
  }

  onAppForeground = () => {
    this.schedule.onAppForeground()
  }

  afterSynchronize = () => {
    this.schedule.afterSynchronize()
  }

  noteAccessToken = (token: string) => {
    this.schedule.noteAccessToken(token)
  }
}
