import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  beginNetdiskOauth,
  hasReservedOauthPopup,
  releaseUnusedOauthPopup,
  takeReservedOauthPopup,
  watchOauthPopupClosed,
} from '@/account/oauthPopup'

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
    beginNetdiskOauth(() => target)
    expect(takeReservedOauthPopup()).toBe(target)
    expect(takeReservedOauthPopup()).toBeUndefined()
  })

  it('keeps a blocked popup as null so the caller can fail', () => {
    beginNetdiskOauth(() => null)
    expect(hasReservedOauthPopup()).toBe(true)
    expect(takeReservedOauthPopup()).toBeNull()
  })

  it('closes a blank window that never became an authorization page', () => {
    const target = fakeWindow()
    beginNetdiskOauth(() => target)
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
