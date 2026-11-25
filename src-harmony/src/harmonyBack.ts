const EXIT_WINDOW_MS = 2000

export type HarmonyBackDeps = {
  exitFullscreen: () => boolean
  popHistoryLayer: () => boolean
  hasWorkspace: () => boolean | Promise<boolean>
  exitWorkspace: () => Promise<void>
  exitApp: () => Promise<void>
  notifyExit: () => void
  now: () => number
  readLast: () => number
  writeLast: (value: number) => void
}

/** Same order as the Capacitor back button: one history layer, then the reader, then confirm exit. */
export const runHarmonyBack = async (deps: HarmonyBackDeps): Promise<void> => {
  if (deps.exitFullscreen()) {
    return
  }
  if (deps.popHistoryLayer()) {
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
