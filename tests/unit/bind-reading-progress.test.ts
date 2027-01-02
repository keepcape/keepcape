import 'fake-indexeddb/auto'
import {
  EventEmitter,
  EventNames,
  Progress,
  type FileLocation,
  type Reader,
} from '@foxycape/core/kernal'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyReadingProgress } from '@/bookshelf/applyReadingProgress'
import { toLocalResource, toRemoteResource } from '@/data-sync/tables/syncTableHelpers'
import { bindReadingProgress, type TouchLastReadInput } from '@/storage/bindReadingProgress'
import { WebStorage } from '@/storage/WebStorage'
import { VueStorage } from '@/stores/VueStorage'

const OWNER = 'user-1'
const BOOK = 'book-1'
let dbSeq = 0

type FakeReader = {
  context?: { id: string; progress?: Progress }
  events: EventEmitter
  getRenderer: () => undefined
  onLocationRequest?: (id: string) => Promise<FileLocation | undefined>
}

const createProgress = (current: number, url: string) => {
  const progress = new Progress(1, current)
  progress.location.url = url
  return progress
}

describe('bindReadingProgress', () => {
  const owner = { getOwnerId: async () => OWNER }
  let inner: WebStorage
  let storage: VueStorage
  let writes: TouchLastReadInput[]

  const openReader = async () => {
    const reader: FakeReader = {
      context: { id: BOOK },
      events: new EventEmitter(),
      getRenderer: () => undefined,
    }
    bindReadingProgress(
      reader as unknown as Reader,
      storage.resource,
      owner.getOwnerId,
      storage.kv,
      {
        touchLastRead: (input) => {
          writes.push(input)
          return applyReadingProgress(storage, owner, input)
        },
      },
    )
    const location = await reader.onLocationRequest?.(BOOK)
    return {
      reader,
      location,
      turn: (progress: Progress) => reader.events.emit(EventNames.ProgressChange, progress),
      // The real reader clears its context before it reports disposal.
      dispose: () => {
        reader.context = undefined
        reader.events.emit(EventNames.ReaderDisposed, reader)
      },
    }
  }

  const readBook = () => storage.resource.getBySimpleId(OWNER, BOOK)

  beforeEach(async () => {
    dbSeq += 1
    inner = new WebStorage({ dbName: `bind-reading-progress-${dbSeq}` })
    storage = new VueStorage(inner, { owner })
    writes = []
    await storage.resource.add(OWNER, { simpleId: BOOK, title: 'Book' })
  })

  afterEach(async () => {
    vi.useRealTimers()
    await inner.dropDb()
    await inner.dispose()
  })

  it('stores the first position on the resource and restores it on reopen', async () => {
    const first = await openReader()
    expect(first.location).toBeUndefined()

    first.turn(createProgress(0.4, 'ch4.xhtml'))
    await vi.waitFor(async () => {
      expect(await readBook()).toMatchObject({
        progress: 0.4,
        readingProgress: { current: 0.4, location: { url: 'ch4.xhtml' } },
      })
    })

    first.dispose()
    expect(writes).toHaveLength(1)

    const second = await openReader()
    expect(second.location?.url).toBe('ch4.xhtml')
    expect(second.reader.context?.progress?.current).toBe(0.4)
    second.dispose()
  })

  it('holds later positions until the reader closes', async () => {
    const first = await openReader()
    first.turn(createProgress(0.2, 'ch2.xhtml'))
    first.turn(createProgress(0.5, 'ch5.xhtml'))
    first.turn(createProgress(0.6, 'ch6.xhtml'))
    expect(writes).toHaveLength(1)

    first.dispose()

    const second = await openReader()
    expect(writes).toHaveLength(2)
    expect(second.location?.url).toBe('ch6.xhtml')
    second.dispose()
  })

  it('writes a held position once the throttle window ends', async () => {
    const first = await openReader()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    first.turn(createProgress(0.2, 'ch2.xhtml'))
    first.turn(createProgress(0.3, 'ch3.xhtml'))
    expect(writes).toHaveLength(1)

    vi.advanceTimersByTime(10_000)
    vi.useRealTimers()
    await vi.waitFor(() => expect(writes).toHaveLength(2))
    expect(writes[1]?.readingProgress?.location.url).toBe('ch3.xhtml')

    first.dispose()
    const second = await openReader()
    expect(writes).toHaveLength(2)
    expect(second.location?.url).toBe('ch3.xhtml')
    second.dispose()
  })

  it('keeps the stored position through other edits and sync conversion', async () => {
    await applyReadingProgress(storage, owner, {
      simpleId: BOOK,
      durationSeconds: 5,
      progress: 0.7,
      readingProgress: createProgress(0.7, 'ch7.xhtml'),
    })
    await applyReadingProgress(storage, owner, { simpleId: BOOK, durationSeconds: 5 })
    const stored = (await readBook())!
    await storage.resource.update(OWNER, { id: stored.id, simpleId: BOOK, title: 'Renamed' })

    const edited = (await readBook())!
    expect(edited).toMatchObject({ title: 'Renamed', duration: 10 })
    const remote = JSON.parse(JSON.stringify(toRemoteResource(edited)))
    expect(toLocalResource(remote).readingProgress?.location.url).toBe('ch7.xhtml')
  })
})
