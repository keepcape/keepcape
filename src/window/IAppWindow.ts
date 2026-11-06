export type AppWindowBoundsListener = () => void

/**
 * Native desktop window chrome. Web hosts omit this from HostContext.
 */
export type IAppWindow = {
  minimize: () => Promise<void>
  maximize: () => Promise<void>
  restore: () => Promise<void>
  toggleMaximized: () => Promise<void>
  close: () => Promise<void>
  queryMaximized: () => Promise<boolean>
  queryFullscreen: () => Promise<boolean>
  enterFullscreen: () => Promise<void>
  exitFullscreen: () => Promise<void>
  subscribeBoundsChange: (listener: AppWindowBoundsListener) => () => void
}
