import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HarmonyUrlOpener } from '../../src-harmony/src/HarmonyUrlOpener'

const { callHarmony, isHarmonyShell } = vi.hoisted(() => ({
  callHarmony: vi.fn(),
  isHarmonyShell: vi.fn(() => true),
}))

vi.mock('../../src-harmony/src/HarmonyBridge', () => ({
  callHarmony: (...args: unknown[]) => callHarmony(...args),
  isHarmonyShell: () => isHarmonyShell(),
}))

describe('HarmonyUrlOpener', () => {
  beforeEach(() => {
    callHarmony.mockReset()
    isHarmonyShell.mockReturnValue(true)
  })

  it('opens an external page in the in-app browser', async () => {
    await new HarmonyUrlOpener().openUrl(' https://github.com/keepcape/keepcape/issues ')

    expect(callHarmony).toHaveBeenCalledWith('openOauth', {
      url: 'https://github.com/keepcape/keepcape/issues',
    })
  })

  it('opens a mailto address in the system mail app', async () => {
    await new HarmonyUrlOpener().openUrl(' mailto:company@tiefeiying.com ')

    expect(callHarmony).toHaveBeenCalledTimes(1)
    expect(callHarmony).toHaveBeenCalledWith('openMail', {
      url: 'mailto:company@tiefeiying.com',
    })
  })

  it('ignores an empty address', async () => {
    await new HarmonyUrlOpener().openUrl('   ')

    expect(callHarmony).not.toHaveBeenCalled()
  })
})
