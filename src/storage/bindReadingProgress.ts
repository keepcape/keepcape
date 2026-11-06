import {
  EventNames,
  type Progress,
  type Reader,
} from '@foxycape/core/kernal'
import { applyStoredReadingProgress } from '@/components/reader-chrome/resolveDisplayProgress'
import {
  SESSION_IDLE_MS,
  serializeLocation,
} from '@/bookshelf/resumeHook/sessionSpan'
import type { SerializedLocation } from '@/bookshelf/resumeHook/types'
import type { IKVStorage } from './IKVStorage'
import type { IReadingProgressStore } from './IReadingProgressStore'
import { ReadingSessionStore } from './ReadingSessionStore'

const LAST_READ_DEBOUNCE_MS = 10_000

export type TouchLastReadInput = {
  simpleId: string
  durationSeconds: number
  progress?: number
}

export type BindReadingProgressOptions = {
  touchLastRead?: (input: TouchLastReadInput) => void | Promise<void>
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
  progressStore: IReadingProgressStore,
  getOwnerId: () => Promise<string>,
  kv: IKVStorage,
  options?: BindReadingProgressOptions,
) => {
  const sessionStore = new ReadingSessionStore(kv)
  let lastWrite = 0
  let lastTick = Date.now()
  let pendingSeconds = 0
  let lastProgressSimpleId = ''
  let lastProgressRatio: number | undefined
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

  const flushSession = (simpleId: string) => {
    lastWrite = Date.now()
    takeTick()
    const seconds = pendingSeconds
    pendingSeconds = 0
    void options?.touchLastRead?.({
      simpleId,
      durationSeconds: seconds,
      progress: lastProgressSimpleId === simpleId ? lastProgressRatio : undefined,
    })
  }

  const scheduleLastRead = (simpleId: string) => {
    if (!options?.touchLastRead) {
      return
    }
    const elapsed = Date.now() - lastWrite
    if (elapsed >= LAST_READ_DEBOUNCE_MS) {
      flushSession(simpleId)
      return
    }
    if (timer != null) {
      clearTimeout(timer)
    }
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
    const progress = await progressStore.get(await getOwnerId(), id)
    applyStoredReadingProgress(reader, progress)
    const start = serializeLocation(progress?.location)
    lastLocation = start
    await beginReadingSession(id, start)
    return progress?.location
  }
  const onProgress = async (progress: Progress) => {
    const id = reader.context?.id
    if (!id) {
      return
    }
    lastProgressSimpleId = id
    lastProgressRatio = toProgressRatio(progress)
    lastLocation = serializeLocation(progress.location)
    await progressStore.save(await getOwnerId(), id, progress)
    scheduleLastRead(id)
    scheduleIdleCommit(id)
  }
  const onDisposed = () => {
    if (timer != null) {
      clearTimeout(timer)
    }
    if (idleTimer != null) {
      clearTimeout(idleTimer)
    }
    const id = reader.context?.id
    if (id) {
      flushSession(id)
      void commitReadingSession(id)
    }
    reader.events.off(EventNames.ProgressChange, onProgress)
    reader.events.off(EventNames.ReaderDisposed, onDisposed)
  }
  reader.events.on(EventNames.ProgressChange, onProgress)
  reader.events.on(EventNames.ReaderDisposed, onDisposed)
}
