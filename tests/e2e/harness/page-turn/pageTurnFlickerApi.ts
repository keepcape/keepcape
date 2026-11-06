export type PageTurnDirection = 'ltr' | 'rtl'

export type PageTurnSample = {
  left: number
  transform: string
}

export type PageTurnFlickerReport = {
  maxJump: number
  samples: PageTurnSample[]
}

export type PageTurnSnapshot = {
  direction: PageTurnDirection
  transform: string
  target: string
  pageLeft: number
}

export type PageTurnFlickerApi = {
  ready: () => Promise<void>
  setDirection: (direction: PageTurnDirection) => Promise<void>
  goToPage: (page: number) => void
  sampleIdle: (frames?: number) => Promise<PageTurnFlickerReport>
  sampleSwipe: (deltaX: number) => Promise<PageTurnFlickerReport>
  snapshot: () => PageTurnSnapshot
}

declare global {
  interface Window {
    __pageTurnFlicker: PageTurnFlickerApi
  }
}

export {}
