export type CaptionSide = 'left' | 'right'

export type AppWindowBoundsListener = () => void

/**
 * Native desktop window chrome. Web hosts omit this from IHostContext.
 */
export type IAppWindow = {
  minimize: () => Promise<void>
  maximize: () => Promise<void>
  restore: () => Promise<void>
  toggleMaximized: () => Promise<void>
  close: () => Promise<void>
  queryMaximized: () => Promise<boolean>
  queryFullscreen: () => Promise<boolean>
  queryCaptionSide: () => Promise<CaptionSide>
  enterFullscreen: () => Promise<void>
  exitFullscreen: () => Promise<void>
  subscribeBoundsChange: (listener: AppWindowBoundsListener) => () => void
}
