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
