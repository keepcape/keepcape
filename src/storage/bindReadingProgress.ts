import {
  EventNames,
  type Progress,
  type Reader,
} from '@foxycape/core/kernal'
import { applyStoredReadingProgress } from './applyStoredReadingProgress'
import {
  SESSION_IDLE_MS,
  serializeLocation,
} from './readingSession'
import type { SerializedLocation } from './readingSession'
import type { IKVStorage } from './IKVStorage'
import type { IResourceStorage } from './IResourceStorage'
import { ReadingSessionStore } from './ReadingSessionStore'

const LAST_READ_DEBOUNCE_MS = 10_000

/** Writes still in flight per book. Reopening a book waits for the write its last reader started. */
const pendingWrites = new Map<string, Promise<void>>()

export type TouchLastReadInput = {
  simpleId: string
  durationSeconds: number
  progress?: number
  readingProgress?: Progress
}

export type IReadingProgressPort = {
  touchLastRead: (input: TouchLastReadInput) => void | Promise<void>
}

const MAX_TICK_SECONDS = 120

const toProgressRatio = (progress: Progress) => {
  if (typeof progress.total !== 'number' || progress.total === 0) {
    return undefined
  }
  if (typeof progress.current !== 'number' || !Number.isFinite(progress.current)) {
    return undefined
  }
  const ratio = progress.current / progress.total
  if (!Number.isFinite(ratio)) {
    return undefined
  }
  return Math.min(1, Math.max(0, ratio))
}

export const bindReadingProgress = (
  reader: Reader,
  resourceStore: Pick<IResourceStorage, 'getBySimpleId'>,
  getOwnerId: () => Promise<string>,
  kv: IKVStorage,
  progressPort: IReadingProgressPort,
) => {
  const sessionStore = new ReadingSessionStore(kv)
  let lastWrite = 0
  let lastTick = Date.now()
  let pendingSeconds = 0
  let lastProgressSimpleId = ''
  let pendingProgress: Progress | undefined
  let lastLocation: SerializedLocation | undefined
  let openSimpleId = ''
  let sessionStartedAt = 0
  let sessionStart: SerializedLocation | undefined
  let sessionStartChapter = ''
  let timer: ReturnType<typeof setTimeout> | undefined
  let idleTimer: ReturnType<typeof setTimeout> | undefined

  const takeTick = () => {
    const now = Date.now()
    const delta = Math.min(MAX_TICK_SECONDS, Math.max(0, Math.floor((now - lastTick) / 1000)))
    lastTick = now
    pendingSeconds += delta
    return pendingSeconds
  }

  const clearTimer = () => {
    if (timer != null) {
      clearTimeout(timer)
      timer = undefined
    }
  }

  const writeProgress = (input: TouchLastReadInput) => {
    const { simpleId } = input
    const previous = pendingWrites.get(simpleId)
    const write = async () => {
      await progressPort.touchLastRead(input)
    }
    const task = (previous ? previous.then(write) : write()).catch(() => undefined)
    pendingWrites.set(simpleId, task)
    void task.then(() => {
      if (pendingWrites.get(simpleId) === task) {
        pendingWrites.delete(simpleId)
      }
    })
  }

  const flushSession = (simpleId: string) => {
    clearTimer()
    lastWrite = Date.now()
    takeTick()
    const seconds = pendingSeconds
    pendingSeconds = 0
    const readingProgress = lastProgressSimpleId === simpleId ? pendingProgress : undefined
    pendingProgress = undefined
    writeProgress({
      simpleId,
      durationSeconds: seconds,
      progress: readingProgress ? toProgressRatio(readingProgress) : undefined,
      readingProgress,
    })
  }

  const flushPending = () => {
    if (pendingProgress && lastProgressSimpleId) {
      flushSession(lastProgressSimpleId)
    }
  }

  const scheduleLastRead = (simpleId: string) => {
    const elapsed = Date.now() - lastWrite
    if (elapsed >= LAST_READ_DEBOUNCE_MS) {
      flushSession(simpleId)
      return
    }
    clearTimer()
    timer = setTimeout(() => flushSession(simpleId), LAST_READ_DEBOUNCE_MS - elapsed)
  }

  const readChapterTitle = async () => {
    const renderer = reader.getRenderer() as
      | { navPointProvider?: { getCurrentNavPoint?: () => Promise<{ title?: string } | null> } }
      | undefined
    try {
      const navPoint = await renderer?.navPointProvider?.getCurrentNavPoint?.()
      return navPoint?.title?.replace(/\s+/g, ' ').trim() ?? ''
    } catch {
      return ''
    }
  }

  const commitReadingSession = async (simpleId: string) => {
    if (!sessionStart || openSimpleId !== simpleId) {
      return
    }
    const endLocation = lastLocation ?? sessionStart
    const endChapter = await readChapterTitle()
    await sessionStore.saveLastSession(simpleId, {
      startedAt: sessionStartedAt,
      endedAt: Date.now(),
      startLocation: sessionStart,
      endLocation,
      ...(sessionStartChapter ? { startChapterTitle: sessionStartChapter } : {}),
      ...(endChapter ? { endChapterTitle: endChapter } : {}),
    })
  }

  const beginReadingSession = async (simpleId: string, location: SerializedLocation) => {
    if (openSimpleId && openSimpleId !== simpleId) {
      await commitReadingSession(openSimpleId)
    }
    if (openSimpleId === simpleId && sessionStart) {
      return
    }
    openSimpleId = simpleId
    sessionStartedAt = Date.now()
    sessionStart = location
    sessionStartChapter = await readChapterTitle()
    lastLocation = location
  }

  const scheduleIdleCommit = (simpleId: string) => {
    if (idleTimer != null) {
      clearTimeout(idleTimer)
    }
    idleTimer = setTimeout(() => {
      void commitReadingSession(simpleId)
    }, SESSION_IDLE_MS)
  }

  reader.onLocationRequest = async (id) => {
    flushPending()
    await pendingWrites.get(id)
    const resource = await resourceStore.getBySimpleId(await getOwnerId(), id)
    const progress = resource?.readingProgress
    applyStoredReadingProgress(reader, progress)
    const start = serializeLocation(progress?.location)
    lastLocation = start
    await beginReadingSession(id, start)
    return progress?.location
  }
  const onProgress = (progress: Progress) => {
    const id = reader.context?.id
    if (!id) {
      return
    }
    if (lastProgressSimpleId !== id) {
      flushPending()
    }
    lastProgressSimpleId = id
    pendingProgress = progress
    lastLocation = serializeLocation(progress.location)
    scheduleLastRead(id)
    scheduleIdleCommit(id)
  }
  const onDisposed = () => {
    clearTimer()
    if (idleTimer != null) {
      clearTimeout(idleTimer)
    }
    const id = reader.context?.id
    if (id) {
      flushSession(id)
      void commitReadingSession(id)
    } else {
      // The reader clears its context before it reports disposal.
      flushPending()
    }
    reader.events.off(EventNames.ProgressChange, onProgress)
    reader.events.off(EventNames.ReaderDisposed, onDisposed)
  }
  reader.events.on(EventNames.ProgressChange, onProgress)
  reader.events.on(EventNames.ReaderDisposed, onDisposed)
}
