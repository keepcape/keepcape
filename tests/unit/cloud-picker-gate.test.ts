import { describe, expect, it } from 'vitest'
import { cloudPickerFollowUp } from '@/bookshelf/import/cloudPickerGate'

describe('cloud picker follow-up', () => {
  it('opens the picker when a netdisk token is already stored', () => {
    expect(cloudPickerFollowUp({ storedAccessToken: 'token', justAuthorized: false })).toBe('open')
    expect(cloudPickerFollowUp({ storedAccessToken: ' token ', justAuthorized: true })).toBe('open')
  })

  it('waits for the next click after this click finishes authorization', () => {
    expect(cloudPickerFollowUp({ storedAccessToken: '', justAuthorized: true })).toBe('authorized')
    expect(cloudPickerFollowUp({ storedAccessToken: '   ', justAuthorized: true })).toBe('authorized')
  })

  it('keeps an authorization failure when no token was stored', () => {
    expect(cloudPickerFollowUp({ storedAccessToken: '', justAuthorized: false })).toBe('auth-failed')
  })
})
