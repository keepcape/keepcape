export type ProbeResult = {
  name: string
  vueMs: number
  decodeMs: number
  paintMs: number
  totalMs: number
  longTaskMs: number
  imgCount: number
  visibleCovers: number
}

export type BookshelfPerfApi = {
  seed: (count: number) => void
  ready: (count: number) => Promise<void>
  warmVisibleCovers: (count: number, size?: number) => Promise<void>
  listMode: () => string
  visibleCount: () => number
  applyPhotoCover: (index: number, size?: number) => Promise<ProbeResult>
  applyEmptyCover: (index: number) => Promise<ProbeResult>
  setExtracting: (index: number) => Promise<ProbeResult>
  applyManyPhotoCovers: (count: number, size?: number) => Promise<ProbeResult[]>
  scrollAndMeasure: (steps?: number, delta?: number) => Promise<{
    count: number
    maxMs: number
    medianMs: number
  }>
}

declare global {
  interface Window {
    __bookshelfPerf: BookshelfPerfApi
  }
}

export {}
