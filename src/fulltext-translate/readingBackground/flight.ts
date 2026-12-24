type ReadingBackgroundRunner<THost> = (simpleId: string, host: THost) => Promise<void>

type ReadingBackgroundJob<THost> = {
  id: string
  host: THost
  promise: Promise<void>
  settle: () => void
}

/** One background summary at a time. A second request for the same book joins the first. */
export const createReadingBackgroundQueue = <THost>() => {
  let runner: ReadingBackgroundRunner<THost> = async () => {}
  const jobs = new Map<string, ReadingBackgroundJob<THost>>()
  const order: string[] = []
  let active = false

  const pump = async () => {
    if (active) {
      return
    }
    const id = order.shift()
    if (!id) {
      return
    }
    const job = jobs.get(id)
    if (!job) {
      void pump()
      return
    }
    active = true
    try {
      await runner(id, job.host)
    } catch {
      // The runner stores its own failure. Closing the book must not reject waiters.
    } finally {
      job.settle()
      jobs.delete(id)
      active = false
      void pump()
    }
  }

  const ensure = (simpleId: string, host: THost) => {
    const id = simpleId.trim()
    if (!id) {
      return Promise.resolve()
    }
    const existing = jobs.get(id)
    if (existing) {
      return existing.promise
    }
    let settle!: () => void
    const promise = new Promise<void>((resolve) => {
      settle = resolve
    })
    jobs.set(id, { id, host, promise, settle })
    order.push(id)
    void pump()
    return promise
  }

  const isBusy = (simpleId?: string) => {
    const id = simpleId?.trim() ?? ''
    if (!id) {
      return jobs.size > 0
    }
    return jobs.has(id)
  }

  return {
    ensure,
    isBusy,
    setRunner: (next: ReadingBackgroundRunner<THost>) => {
      runner = next
    },
  }
}

const readingBackgroundQueue = createReadingBackgroundQueue<unknown>()

export const ensureReadingBackground = readingBackgroundQueue.ensure
export const isReadingBackgroundBusy = readingBackgroundQueue.isBusy
export const setReadingBackgroundRunner = readingBackgroundQueue.setRunner
