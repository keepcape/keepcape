export class CoverExtractQueue<T> {
  private pending: T[] = []
  private running = false
  private currentKey?: string
  private readonly cancelled = new Set<string>()

  constructor(
    private readonly getKey: (item: T) => string,
    private readonly shouldRun: (item: T) => boolean,
    private readonly run: (item: T) => Promise<void>,
    private readonly onCurrentKeyChange?: (key: string | undefined) => void,
    private readonly onPendingChange?: (key: string, isPending: boolean) => void,
  ) {}

  getCurrentKey = () => this.currentKey

  private setCurrentKey = (key: string | undefined) => {
    this.currentKey = key
    this.onCurrentKeyChange?.(key)
  }

  getPendingKeys = () => this.pending.map((item) => this.getKey(item))

  isCancelled = (key: string) => Boolean(key) && this.cancelled.has(key)

  cancel = (keys: readonly string[]) => {
    const drop = new Set(keys.filter(Boolean))
    if (drop.size === 0) {
      return
    }
    this.pending = this.pending.filter((item) => {
      const key = this.getKey(item)
      if (!drop.has(key)) {
        return true
      }
      this.onPendingChange?.(key, false)
      return false
    })
    if (this.currentKey && drop.has(this.currentKey)) {
      this.cancelled.add(this.currentKey)
    }
  }

  enqueue = (items: readonly T[], front = false) => {
    for (const item of items) {
      const key = this.getKey(item)
      if (!key || this.cancelled.has(key) || !this.shouldRun(item) || this.currentKey === key) {
        continue
      }
      this.pending = this.pending.filter((queued) => this.getKey(queued) !== key)
      this.onPendingChange?.(key, true)
      if (front) {
        this.pending.unshift(item)
      } else {
        this.pending.push(item)
      }
    }
    void this.pump()
  }

  prioritize = (item: T) => {
    this.enqueue([item], true)
  }

  private pump = async () => {
    if (this.running) {
      return
    }
    this.running = true
    try {
      while (this.pending.length > 0) {
        const item = this.pending.shift()
        const key = item ? this.getKey(item) : ''
        if (!item || !key || this.cancelled.has(key) || !this.shouldRun(item)) {
          this.onPendingChange?.(key, false)
          continue
        }
        this.setCurrentKey(key)
        try {
          await this.run(item)
        } catch {
          // One book without permission must not reject the queue or skip the rest.
        } finally {
          this.cancelled.delete(key)
          this.setCurrentKey(undefined)
          this.onPendingChange?.(key, false)
        }
      }
    } finally {
      this.running = false
      if (this.pending.length > 0) {
        void this.pump()
      }
    }
  }
}
