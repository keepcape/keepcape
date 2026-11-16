import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SyncPullSchedule, syncPullIntervalMs, type SyncListenClient } from '@/cloud/SyncPullSchedule'

const { links } = vi.hoisted(() => ({
  links: [] as {
    onSync: () => void
    signedGetUrl: () => Promise<string>
    start: ReturnType<typeof vi.fn>
    stop: ReturnType<typeof vi.fn>
    pause: ReturnType<typeof vi.fn>
    reconnect: ReturnType<typeof vi.fn>
  }[],
}))

vi.mock('@/online/OnlineLink', () => ({
  OnlineLink: class {
    start = vi.fn()
    stop = vi.fn()
    pause = vi.fn()
    reconnect = vi.fn()
    constructor(deps: { signedGetUrl: () => Promise<string> }) {
      const entry = {
        onSync: () => undefined,
        signedGetUrl: deps.signedGetUrl,
        start: this.start,
        stop: this.stop,
        pause: this.pause,
        reconnect: this.reconnect,
      }
      this.on = (type: string, handler: () => void) => {
        if (type === 'sync') {
          entry.onSync = handler
        }
        return () => undefined
      }
      links.push(entry)
    }
    on: (type: string, handler: () => void) => () => void = () => () => undefined
  },
}))

const pollingClient: SyncListenClient = {
  apiSettings: { endPoint: 'https://api.example' },
}

const sseClient: SyncListenClient = {
  apiSettings: { endPoint: 'https://api.example' },
  sign: async () => ({ n: '1' }),
}

describe('SyncPullSchedule', () => {
  beforeEach(() => {
    links.length = 0
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('polls on entry and again after the interval when sse is unavailable', async () => {
    const run = vi.fn(async () => undefined)
    const schedule = new SyncPullSchedule({
      apiClient: pollingClient,
      run,
      isStopped: () => false,
      isSyncing: () => false,
      needsRetry: () => false,
    })
    schedule.start('')
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)
    expect(links).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(syncPullIntervalMs - 1)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(run).toHaveBeenCalledTimes(2)
    schedule.stop()
  })

  it('restarts the interval after a local sync', async () => {
    const run = vi.fn(async () => undefined)
    const schedule = new SyncPullSchedule({
      apiClient: pollingClient,
      run,
      isStopped: () => false,
      isSyncing: () => false,
      needsRetry: () => false,
    })
    schedule.start('')
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(10_000)
    await schedule.runNow()
    expect(run).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(syncPullIntervalMs - 1)
    expect(run).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(run).toHaveBeenCalledTimes(3)
    schedule.stop()
  })

  it('pulls once on entry, then only when the listen stream reports sync', async () => {
    const run = vi.fn(async () => undefined)
    const schedule = new SyncPullSchedule({
      apiClient: sseClient,
      run,
      isStopped: () => false,
      isSyncing: () => false,
      needsRetry: () => false,
    })
    schedule.start('token-a')
    expect(links).toHaveLength(1)
    expect(links[0]?.start).toHaveBeenCalledTimes(1)
    await expect(links[0]?.signedGetUrl()).resolves.toBe(
      'https://api.example/reader/online/listen?n=1',
    )

    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(syncPullIntervalMs)
    expect(run).toHaveBeenCalledTimes(1)

    links[0]?.onSync()
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(2)
    schedule.stop()
    expect(links[0]?.stop).toHaveBeenCalled()
  })

  it('retries every 15s after a failed sse sync until one succeeds', async () => {
    let failed = true
    const run = vi.fn(async () => {
      if (run.mock.calls.length >= 2) {
        failed = false
      }
    })
    const schedule = new SyncPullSchedule({
      apiClient: sseClient,
      run,
      isStopped: () => false,
      isSyncing: () => false,
      needsRetry: () => failed,
    })
    schedule.start('token-a')
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(syncPullIntervalMs - 1)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(run).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(syncPullIntervalMs)
    expect(run).toHaveBeenCalledTimes(2)
    schedule.stop()
  })

  it('keeps an immediate follow-up ahead of the failed-sync interval', async () => {
    let syncing = false
    let notifyWhileSyncing = true
    let schedule: SyncPullSchedule
    const run = vi.fn(async () => {
      syncing = true
      if (notifyWhileSyncing) {
        notifyWhileSyncing = false
        links[0]?.onSync()
      }
      syncing = false
      schedule.afterSynchronize()
    })
    schedule = new SyncPullSchedule({
      apiClient: sseClient,
      run,
      isStopped: () => false,
      isSyncing: () => syncing,
      needsRetry: () => true,
    })
    schedule.start('token-a')
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)
    const followedAt = Date.now()
    await vi.advanceTimersToNextTimerAsync()
    expect(run).toHaveBeenCalledTimes(2)
    expect(Date.now() - followedAt).toBeLessThan(syncPullIntervalMs)
    await vi.advanceTimersByTimeAsync(syncPullIntervalMs - 1)
    expect(run).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(run).toHaveBeenCalledTimes(3)
    schedule.stop()
  })

  it('pulls once more when a sync event arrives during a sync', async () => {
    let syncing = false
    let notifyWhileSyncing = true
    let schedule: SyncPullSchedule
    const run = vi.fn(async () => {
      syncing = true
      if (notifyWhileSyncing) {
        notifyWhileSyncing = false
        links[0]?.onSync()
      }
      syncing = false
      schedule.afterSynchronize()
    })
    schedule = new SyncPullSchedule({
      apiClient: sseClient,
      run,
      isStopped: () => false,
      isSyncing: () => syncing,
      needsRetry: () => false,
    })
    expect(links).toHaveLength(1)
    schedule.start('token-a')
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersToNextTimerAsync()
    expect(run).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(syncPullIntervalMs)
    expect(run).toHaveBeenCalledTimes(2)
    schedule.stop()
  })

  it('pauses the stream when offline and pulls once when it returns', async () => {
    const run = vi.fn(async () => undefined)
    const schedule = new SyncPullSchedule({
      apiClient: sseClient,
      run,
      isStopped: () => false,
      isSyncing: () => false,
      needsRetry: () => false,
    })
    schedule.start('token-a')
    await vi.advanceTimersByTimeAsync(0)
    window.dispatchEvent(new Event('offline'))
    expect(links[0]?.pause).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new Event('online'))
    expect(links[0]?.start).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(2)
    schedule.stop()
  })

  it('does nothing on foreground until sync has started', async () => {
    const run = vi.fn(async () => undefined)
    const schedule = new SyncPullSchedule({
      apiClient: sseClient,
      run,
      isStopped: () => false,
      isSyncing: () => false,
      needsRetry: () => false,
    })
    schedule.onAppForeground()
    await vi.advanceTimersByTimeAsync(0)
    expect(run).not.toHaveBeenCalled()
    expect(links[0]?.start).not.toHaveBeenCalled()
    expect(links[0]?.reconnect).not.toHaveBeenCalled()
  })

  it('re-signs the stream and pulls once when the app returns to the foreground', async () => {
    const run = vi.fn(async () => undefined)
    const schedule = new SyncPullSchedule({
      apiClient: sseClient,
      run,
      isStopped: () => false,
      isSyncing: () => false,
      needsRetry: () => false,
    })
    schedule.start('token-a')
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)

    schedule.onAppForeground()
    expect(links[0]?.start).toHaveBeenCalledTimes(2)
    expect(links[0]?.reconnect).toHaveBeenCalledTimes(1)
    expect(run).toHaveBeenCalledTimes(2)
    schedule.stop()
  })

  it('pulls once more after the current sync when the app returns mid-sync', async () => {
    let syncing = false
    let returnedDuringSync = true
    let schedule: SyncPullSchedule
    const run = vi.fn(async () => {
      syncing = true
      if (returnedDuringSync) {
        returnedDuringSync = false
        schedule.onAppForeground()
      }
      syncing = false
      schedule.afterSynchronize()
    })
    schedule = new SyncPullSchedule({
      apiClient: sseClient,
      run,
      isStopped: () => false,
      isSyncing: () => syncing,
      needsRetry: () => false,
    })
    schedule.start('token-a')
    await vi.advanceTimersByTimeAsync(0)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersToNextTimerAsync()
    expect(run).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(syncPullIntervalMs)
    expect(run).toHaveBeenCalledTimes(2)
    schedule.stop()
  })

  it('reconnects the stream when the access token changes', async () => {
    const run = vi.fn(async () => undefined)
    const schedule = new SyncPullSchedule({
      apiClient: sseClient,
      run,
      isStopped: () => false,
      isSyncing: () => false,
      needsRetry: () => false,
    })
    schedule.start('token-a')
    schedule.noteAccessToken('token-a')
    expect(links[0]?.reconnect).not.toHaveBeenCalled()

    schedule.noteAccessToken('token-b')
    expect(links[0]?.start).toHaveBeenCalledTimes(2)
    expect(links[0]?.reconnect).toHaveBeenCalledTimes(1)

    schedule.noteAccessToken('')
    expect(links[0]?.stop).toHaveBeenCalledTimes(1)
    schedule.stop()
  })
})
