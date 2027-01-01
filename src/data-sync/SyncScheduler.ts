import type { ISyncOrchestrator } from './ISyncOrchestrator'
import type { ISyncScheduler } from './ISyncScheduler'

/** Drive and WebDAV poll interval. Matches the official poller. */
export const syncPollIntervalMs = 15_000

/** Polls enabled file channels. Official SSE stays outside this scheduler. */
export class SyncScheduler implements ISyncScheduler {
  private timer: ReturnType<typeof setTimeout> | undefined
  private stopped = true

  constructor(
    private readonly orchestrator: ISyncOrchestrator,
    private readonly intervalMs = syncPollIntervalMs,
  ) {}

  start = () => {
    this.stopped = false
    void this.boot()
  }

  private boot = async () => {
    await this.orchestrator.start()
    if (this.stopped) {
      return
    }
    await this.runNow()
  }

  stop = () => {
    this.stopped = true
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    void this.orchestrator.stop()
  }

  runNow = async () => {
    if (this.stopped) {
      return
    }
    try {
      await this.orchestrator.syncOnce()
    } finally {
      this.scheduleNext()
    }
  }

  onAppForeground = () => {
    if (!this.stopped) {
      void this.runNow()
    }
  }

  private scheduleNext = () => {
    if (this.stopped) {
      return
    }
    if (this.timer) {
      clearTimeout(this.timer)
    }
    this.timer = setTimeout(() => {
      void this.runNow()
    }, this.intervalMs)
  }
}
