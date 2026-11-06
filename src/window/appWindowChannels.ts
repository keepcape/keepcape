export const appWindowChannels = {
  minimize: 'appWindow:minimize',
  maximize: 'appWindow:maximize',
  restore: 'appWindow:restore',
  toggleMaximized: 'appWindow:toggleMaximized',
  close: 'appWindow:close',
  queryMaximized: 'appWindow:queryMaximized',
  boundsChanged: 'appWindow:boundsChanged',
} as const

export type AppWindowChannel = (typeof appWindowChannels)[keyof typeof appWindowChannels]
