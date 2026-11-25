import { describe, expect, it, vi } from 'vitest'
import { runHarmonyBack } from '../../src-harmony/src/harmonyBack'

const createDeps = (popped = false) => {
  let last = 0
  const historyBack = vi.fn()
  const popHistoryLayer = vi.fn(() => popped)
  const exitWorkspace = vi.fn(async () => undefined)
  const exitApp = vi.fn(async () => undefined)
  const notifyExit = vi.fn()
  let hasWorkspace = false
  let fullscreen = false
  let now = 10_000
  return {
    historyBack,
    popHistoryLayer,
    exitWorkspace,
    exitApp,
    notifyExit,
    setHasWorkspace: (value: boolean) => {
      hasWorkspace = value
    },
    setFullscreen: (value: boolean) => {
      fullscreen = value
    },
    setNow: (value: number) => {
      now = value
    },
    deps: {
      exitFullscreen: () => fullscreen,
      popHistoryLayer,
      historyBack,
      hasWorkspace: () => hasWorkspace,
      exitWorkspace,
      exitApp,
      notifyExit,
      now: () => now,
      readLast: () => last,
      writeLast: (value: number) => {
        last = value
      },
    },
  }
}

describe('Harmony back button', () => {
  it('closes one history layer and does not exit when a layer is open', async () => {
    const harness = createDeps(true)

    await runHarmonyBack({ canGoBack: false }, harness.deps)

    expect(harness.popHistoryLayer).toHaveBeenCalledTimes(1)
    expect(harness.historyBack).not.toHaveBeenCalled()
    expect(harness.exitWorkspace).not.toHaveBeenCalled()
    expect(harness.exitApp).not.toHaveBeenCalled()
    expect(harness.notifyExit).not.toHaveBeenCalled()
  })

  it('pops history when the native flag says the web view can go back', async () => {
    const harness = createDeps(false)

    await runHarmonyBack({ canGoBack: true }, harness.deps)

    expect(harness.historyBack).toHaveBeenCalledTimes(1)
    expect(harness.exitApp).not.toHaveBeenCalled()
  })

  it('exits the reader when there is no history layer', async () => {
    const harness = createDeps(false)
    harness.setHasWorkspace(true)

    await runHarmonyBack({ canGoBack: false }, harness.deps)

    expect(harness.historyBack).not.toHaveBeenCalled()
    expect(harness.exitWorkspace).toHaveBeenCalledTimes(1)
    expect(harness.exitApp).not.toHaveBeenCalled()
  })

  it('asks once on the home screen and exits on the second press', async () => {
    const harness = createDeps(false)
    harness.setNow(5_000)

    await runHarmonyBack({}, harness.deps)

    expect(harness.notifyExit).toHaveBeenCalledTimes(1)
    expect(harness.exitApp).not.toHaveBeenCalled()

    harness.setNow(6_000)
    await runHarmonyBack({}, harness.deps)

    expect(harness.exitApp).toHaveBeenCalledTimes(1)
  })

  it('leaves fullscreen before popping history', async () => {
    const harness = createDeps(true)
    harness.setFullscreen(true)

    await runHarmonyBack({}, harness.deps)

    expect(harness.popHistoryLayer).not.toHaveBeenCalled()
    expect(harness.historyBack).not.toHaveBeenCalled()
    expect(harness.exitApp).not.toHaveBeenCalled()
  })
})
