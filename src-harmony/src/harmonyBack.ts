const EXIT_WINDOW_MS = 2000

export const nativeBackCanGoBack = (payload: unknown): boolean => {
  if (typeof payload !== 'object' || payload === null || !('canGoBack' in payload)) {
    return false
  }
  return (payload as { canGoBack?: boolean }).canGoBack === true
}

export type HarmonyBackDeps = {
  exitFullscreen: () => boolean
  popHistoryLayer: () => boolean
  historyBack: () => void
  hasWorkspace: () => boolean | Promise<boolean>
  exitWorkspace: () => Promise<void>
  exitApp: () => Promise<void>
  notifyExit: () => void
  now: () => number
  readLast: () => number
  writeLast: (value: number) => void
}

/** Same order as the Capacitor back button: one history layer, then the reader, then confirm exit. */
export const runHarmonyBack = async (payload: unknown, deps: HarmonyBackDeps): Promise<void> => {
  if (deps.exitFullscreen()) {
    return
  }
  if (deps.popHistoryLayer()) {
    return
  }
  if (nativeBackCanGoBack(payload)) {
    deps.historyBack()
    return
  }
  if (await deps.hasWorkspace()) {
    await deps.exitWorkspace()
    return
  }
  const now = deps.now()
  if (now - deps.readLast() < EXIT_WINDOW_MS) {
    await deps.exitApp()
    return
  }
  deps.writeLast(now)
  deps.notifyExit()
}
