import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  beginNetdiskOauth,
  hasReservedOauthPopup,
  releaseUnusedOauthPopup,
  takeReservedOauthPopup,
  watchOauthPopupClosed,
} from '@/netdisk/oauthPopup'

const fakeWindow = () => {
  const target = {
    closed: false,
    close() {
      target.closed = true
    },
  }
  return target as unknown as Window
}

describe('netdisk oauth popup', () => {
  afterEach(() => {
    releaseUnusedOauthPopup()
    vi.useRealTimers()
  })

  it('returns the window reserved in the click', () => {
    const target = fakeWindow()
    beginNetdiskOauth({ open: () => target })
    expect(takeReservedOauthPopup()).toBe(target)
    expect(takeReservedOauthPopup()).toBeUndefined()
  })

  it('skips the blank window when the host uses an embedded consent view', () => {
    const open = vi.fn(() => fakeWindow())
    beginNetdiskOauth({ usesEmbeddedOauth: true, open })
    expect(open).not.toHaveBeenCalled()
    expect(hasReservedOauthPopup()).toBe(false)
  })

  it('keeps a blocked popup as null so the caller can fail', () => {
    beginNetdiskOauth({ open: () => null })
    expect(hasReservedOauthPopup()).toBe(true)
    expect(takeReservedOauthPopup()).toBeNull()
  })

  it('closes a blank window that never became an authorization page', () => {
    const target = fakeWindow()
    beginNetdiskOauth({ open: () => target })
    releaseUnusedOauthPopup()
    expect(target.closed).toBe(true)
    expect(hasReservedOauthPopup()).toBe(false)
  })

  it('reports when the authorization window is closed', () => {
    vi.useFakeTimers()
    const target = fakeWindow()
    let closed = false
    const stop = watchOauthPopupClosed(target, () => {
      closed = true
    })
    target.closed = true
    vi.advanceTimersByTime(400)
    expect(closed).toBe(true)
    stop()
  })
})
