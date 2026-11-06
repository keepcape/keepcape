import { fetchEventSource } from '@microsoft/fetch-event-source'

const initialDelayMs = 1_000
const maxDelayMs = 15_000

export type OnlineMessageHandler = (data: unknown) => void

export type OnlineLinkDeps = {
  /** Fresh signed URL. The previous nonce cannot be reused. */
  signedGetUrl: () => Promise<string>
  isOnline: () => boolean
}

/**
 * Client-owned SSE. The server never reconnects this stream.
 * Messages are `{ type, data }`. Unknown types and bad payloads are ignored.
 * Retries run only while this device still considers the network usable.
 */
export class OnlineLink {
  private stopped = true
  private paused = true
  private running = false
  private opened = false
  private abort: AbortController | undefined
  private wake: (() => void) | undefined
  private readonly handlers = new Map<string, Set<OnlineMessageHandler>>()

  constructor(private readonly deps: OnlineLinkDeps) {}

  get isOpen() {
    return this.opened && !this.stopped && !this.paused
  }

  /** Listen for one message type. The returned function removes that listener. */
  on = (type: string, handler: OnlineMessageHandler) => {
    const current = this.handlers.get(type)
    if (current) {
      current.add(handler)
    } else {
      this.handlers.set(type, new Set([handler]))
    }
    return () => {
      const listeners = this.handlers.get(type)
      if (!listeners) {
        return
      }
      listeners.delete(handler)
      if (listeners.size === 0) {
        this.handlers.delete(type)
      }
    }
  }

  /** Open or keep the stream. A new URL is signed after each drop. */
  start = () => {
    this.stopped = false
    this.paused = false
    this.wake?.()
    if (this.running) {
      return
    }
    this.running = true
    void this.run()
  }

  /** Stop retrying until {@link start}. Used when the network is down. */
  pause = () => {
    this.paused = true
    this.opened = false
    this.abort?.abort()
    this.wake?.()
  }

  /** Drop the current stream and sign a new URL if the link should stay up. */
  reconnect = () => {
    if (this.stopped || this.paused) {
      return
    }
    this.opened = false
    this.abort?.abort()
  }

  stop = () => {
    this.stopped = true
    this.paused = true
    this.opened = false
    this.abort?.abort()
    this.wake?.()
  }

  private run = async () => {
    let delayMs = initialDelayMs
    try {
      while (!this.stopped) {
        if (this.paused || !this.deps.isOnline()) {
          await this.waitUntilResumed()
          continue
        }
        const abort = new AbortController()
        this.abort = abort
        let unauthorized = false
        try {
          const url = await this.deps.signedGetUrl()
          if (this.stopped || this.paused || abort.signal.aborted) {
            continue
          }
          await fetchEventSource(url, {
            method: 'GET',
            signal: abort.signal,
            openWhenHidden: true,
            onopen: async (response) => {
              const contentType = response.headers.get('content-type') ?? ''
              if (response.status === 401 || response.status === 403) {
                unauthorized = true
                throw new Error('sse-unauthorized')
              }
              if (!response.ok || !contentType.includes('text/event-stream')) {
                throw new Error(`sse-open-${response.status}`)
              }
              this.opened = true
              delayMs = initialDelayMs
            },
            onmessage: (event) => {
              this.dispatch(event.data)
            },
            onerror: (error) => {
              throw error instanceof Error ? error : new Error('sse-error')
            },
          })
        } catch {
          this.opened = false
        }
        if (this.stopped) {
          return
        }
        if (unauthorized) {
          this.paused = true
          continue
        }
        if (abort.signal.aborted && !this.paused && this.deps.isOnline()) {
          continue
        }
        if (this.paused || !this.deps.isOnline()) {
          continue
        }
        await this.sleep(delayMs)
        delayMs = Math.min(delayMs * 2, maxDelayMs)
      }
    } finally {
      this.running = false
      this.opened = false
    }
  }

  private dispatch = (raw: string) => {
    if (!raw) {
      return
    }
    let message: { type?: unknown; data?: unknown }
    try {
      message = JSON.parse(raw) as { type?: unknown; data?: unknown }
    } catch {
      return
    }
    if (typeof message.type !== 'string' || message.type.length === 0) {
      return
    }
    const listeners = this.handlers.get(message.type)
    if (!listeners || listeners.size === 0) {
      return
    }
    for (const handler of [...listeners]) {
      handler(message.data)
    }
  }

  private waitUntilResumed = () =>
    new Promise<void>((resolve) => {
      if (!this.paused && !this.stopped && this.deps.isOnline()) {
        resolve()
        return
      }
      this.wake = () => {
        this.wake = undefined
        resolve()
      }
    })

  private sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.wake = undefined
        resolve()
      }, ms)
      this.wake = () => {
        clearTimeout(timer)
        this.wake = undefined
        resolve()
      }
    })
}
