import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  canRequestAppReview,
  getAppReviewUrl,
  requestAppReview,
} from '@/app-review/requestAppReview'

const open = vi.fn()

afterEach(() => {
  open.mockReset()
  vi.unstubAllGlobals()
})

describe('getAppReviewUrl', () => {
  it('trims a configured store URL', () => {
    expect(getAppReviewUrl({ store: { reviewUrl: '  https://example.com/review  ' } })).toBe(
      'https://example.com/review',
    )
    expect(getAppReviewUrl({ store: { reviewUrl: '   ' } })).toBeUndefined()
    expect(getAppReviewUrl({})).toBeUndefined()
  })
})

describe('canRequestAppReview', () => {
  it('is false without a store URL', () => {
    expect(canRequestAppReview({ appConfig: {} })).toBe(false)
  })

  it('is false when only a native review hook is available', () => {
    expect(canRequestAppReview({ appConfig: {}, requestReview: async () => undefined })).toBe(false)
  })

  it('is true when a store URL is configured', () => {
    expect(
      canRequestAppReview({ appConfig: { store: { reviewUrl: 'https://example.com/review' } } }),
    ).toBe(true)
  })

  it('hides a Play Store link outside the Google Play package', () => {
    const reviewUrl = 'https://play.google.com/store/apps/details?id=com.keepcape.reader'
    expect(
      canRequestAppReview({
        appConfig: { apiSettings: { appId: 4 }, store: { reviewUrl } },
      }),
    ).toBe(false)
    expect(canRequestAppReview({ appConfig: { store: { reviewUrl } } })).toBe(false)
  })

  it('shows a Play Store link on the Google Play package', () => {
    const reviewUrl = 'https://play.google.com/store/apps/details?id=com.keepcape.reader'
    expect(
      canRequestAppReview({
        appConfig: { apiSettings: { appId: 15 }, store: { reviewUrl } },
      }),
    ).toBe(true)
    expect(
      canRequestAppReview({
        appConfig: { apiSettings: { appId: '15' }, store: { reviewUrl: `  ${reviewUrl}  ` } },
      }),
    ).toBe(true)
  })

  it('keeps other store links visible', () => {
    expect(
      canRequestAppReview({
        appConfig: {
          apiSettings: { appId: 5 },
          store: { reviewUrl: 'https://apps.apple.com/app/id6814303783' },
        },
      }),
    ).toBe(true)
    expect(
      canRequestAppReview({
        appConfig: { store: { reviewUrl: 'https://apps.microsoft.com/detail/9N2WXR544G8X' } },
      }),
    ).toBe(true)
  })
})

describe('requestAppReview', () => {
  it('prefers the native review hook', async () => {
    vi.stubGlobal('window', { ...window, open })
    const requestReview = vi.fn(async () => undefined)
    await requestAppReview({
      requestReview,
      appConfig: { store: { reviewUrl: 'https://example.com/review' } },
    })
    expect(requestReview).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
  })

  it('opens the store URL when native review fails', async () => {
    vi.stubGlobal('open', open)
    await requestAppReview({
      requestReview: async () => {
        throw new Error('quota')
      },
      appConfig: { store: { reviewUrl: 'https://example.com/review' } },
    })
    expect(open).toHaveBeenCalledWith('https://example.com/review', '_blank', 'noopener,noreferrer')
  })

  it('opens the store URL when there is no native hook', async () => {
    vi.stubGlobal('open', open)
    await requestAppReview({
      appConfig: { store: { reviewUrl: 'https://example.com/review' } },
    })
    expect(open).toHaveBeenCalledWith('https://example.com/review', '_blank', 'noopener,noreferrer')
  })
})
