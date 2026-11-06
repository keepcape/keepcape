export const COVER_CACHE_LIMIT = 80

/** In-memory LRU of display cover src strings. Does not persist. */
export class CoverCache {
  private readonly order: string[] = []
  private readonly srcById = new Map<string, string>()
  private readonly pinned = new Set<string>()

  constructor(private readonly limit = COVER_CACHE_LIMIT) {}

  get size() {
    return this.srcById.size
  }

  has = (simpleId: string) => Boolean(simpleId) && this.srcById.has(simpleId)

  get = (simpleId: string) => {
    if (!simpleId) {
      return ''
    }
    return this.srcById.get(simpleId) ?? ''
  }

  touch = (simpleId: string) => {
    if (!this.has(simpleId)) {
      return
    }
    this.moveToRecent(simpleId)
  }

  /** Keep a slot so a later extract can fill the visible card without evicting neighbors. */
  reserve = (simpleId: string) => {
    if (!simpleId || this.srcById.has(simpleId)) {
      this.touch(simpleId)
      return
    }
    this.srcById.set(simpleId, '')
    this.order.push(simpleId)
    this.evict()
  }

  set = (simpleId: string, src: string) => {
    if (!simpleId) {
      return
    }
    if (this.srcById.has(simpleId)) {
      this.srcById.set(simpleId, src)
      this.moveToRecent(simpleId)
      return
    }
    this.srcById.set(simpleId, src)
    this.order.push(simpleId)
    this.evict()
  }

  pin = (simpleId: string) => {
    if (!simpleId) {
      return
    }
    this.pinned.add(simpleId)
  }

  unpin = (simpleId?: string) => {
    if (!simpleId) {
      this.pinned.clear()
      return
    }
    this.pinned.delete(simpleId)
  }

  isPinned = (simpleId: string) => this.pinned.has(simpleId)

  delete = (simpleId: string) => {
    if (!simpleId || !this.srcById.delete(simpleId)) {
      return
    }
    const index = this.order.indexOf(simpleId)
    if (index >= 0) {
      this.order.splice(index, 1)
    }
  }

  clear = () => {
    if (this.pinned.size === 0) {
      this.srcById.clear()
      this.order.length = 0
      return
    }
    for (const id of [...this.order]) {
      if (!this.pinned.has(id)) {
        this.delete(id)
      }
    }
  }

  private moveToRecent = (simpleId: string) => {
    const index = this.order.indexOf(simpleId)
    if (index >= 0) {
      this.order.splice(index, 1)
    }
    this.order.push(simpleId)
  }

  private evict = () => {
    while (this.order.length > this.limit) {
      const index = this.order.findIndex((id) => !this.pinned.has(id))
      if (index < 0) {
        return
      }
      const id = this.order[index]
      this.order.splice(index, 1)
      if (id) {
        this.srcById.delete(id)
      }
    }
  }
}
