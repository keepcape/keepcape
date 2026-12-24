export type SerializedLocation = {
  url: string
  current?: number
  unit?: string
  textOffset?: number
  total?: number
}

export type ReadingSessionSpan = {
  startedAt: number
  endedAt: number
  startLocation: SerializedLocation
  endLocation: SerializedLocation
  startChapterTitle?: string
  endChapterTitle?: string
}

export type ReadingSessionRecord = {
  lastSession?: ReadingSessionSpan
}

export type ResumeHookText = {
  recap: string
  hook: string
  endedAt: number
  locationKey: string
}

export const RESUME_HOOK_GAP_MS = 24 * 60 * 60 * 1000
export const MIN_SESSION_CHARS = 400
export const SESSION_IDLE_MS = 10 * 60 * 1000

export const serializeLocation = (location?: {
  url?: string
  current?: number
  unit?: string
  textOffset?: number
  total?: number
}): SerializedLocation => ({
  url: location?.url?.trim() || '0',
  ...(typeof location?.current === 'number' && Number.isFinite(location.current)
    ? { current: location.current }
    : {}),
  ...(location?.unit ? { unit: location.unit } : {}),
  ...(typeof location?.textOffset === 'number' && Number.isFinite(location.textOffset)
    ? { textOffset: location.textOffset }
    : {}),
  ...(typeof location?.total === 'number' && Number.isFinite(location.total)
    ? { total: location.total }
    : {}),
})

export const locationKey = (start: SerializedLocation, end: SerializedLocation) =>
  [
    start.url,
    start.unit ?? '',
    start.current ?? '',
    start.textOffset ?? '',
    start.total ?? '',
    end.url,
    end.unit ?? '',
    end.current ?? '',
    end.textOffset ?? '',
    end.total ?? '',
  ].join('|')

export const estimateMovedChars = (start: SerializedLocation, end: SerializedLocation) => {
  if (start.url !== end.url) {
    return MIN_SESSION_CHARS + 1
  }
  if (typeof start.textOffset === 'number' && typeof end.textOffset === 'number') {
    return Math.abs(end.textOffset - start.textOffset)
  }
  if (start.unit === 'page' || end.unit === 'page') {
    const from = start.current ?? 0
    const to = end.current ?? 0
    return Math.abs(to - from) * 350
  }
  if (typeof start.current === 'number' && typeof end.current === 'number') {
    return Math.abs(end.current - start.current) * 8000
  }
  return 0
}

export const shouldReplaceLastSession = (next: ReadingSessionSpan) =>
  estimateMovedChars(next.startLocation, next.endLocation) >= MIN_SESSION_CHARS

export const shouldShowResumeHook = (endedAt: number | undefined, now: number) => {
  if (typeof endedAt !== 'number' || !Number.isFinite(endedAt)) {
    return false
  }
  return now - endedAt >= RESUME_HOOK_GAP_MS
}

export const resumeGapAnchor = (sessionEndedAt?: number, lastReadDate?: number) => {
  const candidates = [sessionEndedAt, lastReadDate].filter(
    (value): value is number => typeof value === 'number' && Number.isFinite(value),
  )
  if (candidates.length === 0) {
    return undefined
  }
  return Math.max(...candidates)
}
