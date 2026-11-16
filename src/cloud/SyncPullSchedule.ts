import { combineUrlSegments, stringifyParamters } from '@foxycape/core/kernal/common/url'
import { OnlineLink } from '../online/OnlineLink'
import { onlineListenPath, onlineSyncType } from '../online/onlineChannel'

/** Remote pull interval when SSE is off. Matches the previous poller. */
export const syncPullIntervalMs = 15_000

/**
 * Turn this off to keep the 15s poller even when the API client can sign.
 * A client without `sign` always polls, so unit tests stay on the timer path.
 */
export const useSsePull = true

export type SyncListenClient = {
  apiSettings: { endPoint: string }
  sign?: (methodParameters: unknown) => Promise<Record<string, unknown>>
}

export type SyncPullScheduleDeps = {
  apiClient: SyncListenClient
  /** One sync attempt. The caller applies the hold and stopped checks. */
  run: () => Promise<void>
  isStopped: () => boolean
  isSyncing: () => boolean
  /** True when the last attempt failed. SSE mode keeps polling until this is false. */
  needsRetry: () => boolean
}

/**
 * Decides when a remote pull runs.
 * SSE off: sync once on entry, then every {@link syncPullIntervalMs}.
 * SSE on: sync once on entry, then when the listen stream reports type `sync`.
 * A failed SSE attempt also retries every {@link syncPullIntervalMs} until one succeeds.
 */
export class SyncPullSchedule {
  private timer: ReturnType<typeof setTimeout> | undefined
  private stopped = true
  private pullAfterCurrent = false
  private onlineBound = false
  private knownAccessToken: string | undefined
  private readonly link: OnlineLink | undefined

  constructor(private readonly deps: SyncPullScheduleDeps) {
    const sign = deps.apiClient.sign
    if (!useSsePull || typeof sign !== 'function') {
      return
    }
    const client = deps.apiClient
    this.link = new OnlineLink({
      signedGetUrl: async () => {
        const parameters = await sign.call(client, {})
        const query = stringifyParamters(parameters)
        const url = combineUrlSegments(client.apiSettings.endPoint, onlineListenPath)
        return query ? `${url}?${query}` : url
      },
      isOnline: () => this.isOnline(),
    })
    this.link.on(onlineSyncType, () => {
      this.onRemoteNotify()
    })
  }

  /** Open the entry pull. SSE mode also opens the listen stream. */
  start = (accessToken: string) => {
    this.stopped = false
    this.knownAccessToken = accessToken
    if (this.link) {
      this.bindOnline()
      this.link.start()
    }
    this.arm(0)
  }

  stop = () => {
    this.stopped = true
    this.pullAfterCurrent = false
    this.clearTimer()
    this.unbindOnline()
    this.link?.stop()
  }

  /**
   * Run one sync now.
   * Polling mode starts the 15s clock after this attempt.
   * SSE mode starts that clock only while {@link SyncPullScheduleDeps.needsRetry} is true.
   * An immediate follow-up already armed by {@link afterSynchronize} is left in place.
   */
  runNow = async () => {
    this.clearTimer()
    if (!this.stopped && !this.deps.isStopped()) {
      await this.deps.run()
    }
    if (this.stopped || this.timer) {
      return
    }
    if (!this.link || this.deps.needsRetry()) {
      this.arm(syncPullIntervalMs)
    }
  }

  /**
   * A sync attempt finished. If a listen event arrived mid-sync, pull once more.
   */
  afterSynchronize = () => {
    if (!this.pullAfterCurrent || this.stopped || this.deps.isStopped()) {
      this.pullAfterCurrent = false
      return
    }
    this.pullAfterCurrent = false
    this.arm(0)
  }

  /**
   * The app returned to the foreground.
   * A stopped schedule does nothing. A running one re-signs the listen stream and pulls once.
   * The pull is started directly. A timer queued while the WebView was frozen often never fires.
   * A pull that is already running is followed by one more when it finishes.
   */
  onAppForeground = () => {
    if (this.stopped) {
      return
    }
    if (this.link) {
      this.link.start()
      this.link.reconnect()
    }
    if (this.deps.isStopped()) {
      return
    }
    if (this.deps.isSyncing()) {
      this.pullAfterCurrent = true
      return
    }
    void this.runNow()
  }

  /** Re-sign the listen stream when the access token changes. */
  noteAccessToken = (token: string) => {
    const previous = this.knownAccessToken
    this.knownAccessToken = token
    if (!this.link || this.stopped || previous === undefined || previous === token) {
      return
    }
    if (!token) {
      this.link.stop()
      return
    }
    this.link.start()
    this.link.reconnect()
  }

  private onRemoteNotify = () => {
    if (this.stopped || this.deps.isStopped()) {
      return
    }
    if (this.deps.isSyncing()) {
      this.pullAfterCurrent = true
      return
    }
    this.arm(0)
  }

  private arm = (delayMs: number) => {
    this.clearTimer()
    this.timer = setTimeout(() => {
      this.timer = undefined
      if (this.stopped || this.deps.isStopped()) {
        return
      }
      void this.runNow()
    }, delayMs)
  }

  private clearTimer = () => {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
  }

  private isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false

  private bindOnline = () => {
    if (this.onlineBound || typeof window === 'undefined') {
      return
    }
    this.onlineBound = true
    window.addEventListener('online', this.onOnline)
    window.addEventListener('offline', this.onOffline)
  }

  private unbindOnline = () => {
    if (!this.onlineBound || typeof window === 'undefined') {
      this.onlineBound = false
      return
    }
    window.removeEventListener('online', this.onOnline)
    window.removeEventListener('offline', this.onOffline)
    this.onlineBound = false
  }

  private onOnline = () => {
    if (this.stopped) {
      return
    }
    this.link?.start()
    this.arm(0)
  }

  private onOffline = () => {
    this.link?.pause()
  }
}
