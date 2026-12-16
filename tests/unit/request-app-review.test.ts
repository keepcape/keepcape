import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  canRequestAppReview,
  getAppReviewUrl,
  requestAppReview,
  toWriteReviewUrl,
} from '@/app-review/requestAppReview'

const open = vi.fn()

afterEach(() => {
  open.mockReset()
  vi.restoreAllMocks()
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

  it('shows the mainland entry without a store URL', () => {
    expect(canRequestAppReview({ appConfig: { store: { reviewKind: 'cn-oem' } } })).toBe(true)
  })

  it('shows the AppGallery entry without a store URL', () => {
    expect(canRequestAppReview({ appConfig: { store: { reviewKind: 'app-gallery' } } })).toBe(true)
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

describe('toWriteReviewUrl', () => {
  it('adds the Apple write-review action on macOS', () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      platform: 'MacIntel',
      maxTouchPoints: 0,
    })
    expect(toWriteReviewUrl('https://apps.apple.com/app/id6814303783')).toBe(
      'https://apps.apple.com/app/id6814303783?action=write-review',
    )
  })

  it('opens the App Store app on iPhone and iPad', () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
      platform: 'iPhone',
      maxTouchPoints: 5,
    })
    expect(toWriteReviewUrl('https://apps.apple.com/app/id6814303783')).toBe(
      'itms-apps://apps.apple.com/app/id6814303783?action=write-review',
    )
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      platform: 'MacIntel',
      maxTouchPoints: 5,
    })
    expect(toWriteReviewUrl('https://apps.apple.com/cn/app/id6814303783')).toBe(
      'itms-apps://apps.apple.com/cn/app/id6814303783?action=write-review',
    )
  })

  it('leaves Play and Microsoft Store links unchanged', () => {
    expect(
      toWriteReviewUrl('https://play.google.com/store/apps/details?id=com.keepcape.reader'),
    ).toBe('https://play.google.com/store/apps/details?id=com.keepcape.reader')
    expect(toWriteReviewUrl('ms-windows-store://review/?ProductId=9N2WXR544G8X')).toBe(
      'ms-windows-store://review/?ProductId=9N2WXR544G8X',
    )
  })
})

describe('requestAppReview', () => {
  it('opens the store page instead of the native rating sheet', async () => {
    vi.spyOn(window, 'open').mockImplementation(open)
    const requestReview = vi.fn(async () => undefined)
    await requestAppReview({
      requestReview,
      appConfig: { store: { reviewUrl: 'https://example.com/review' } },
    })
    expect(requestReview).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalledWith('https://example.com/review', '_blank', 'noopener,noreferrer')
  })

  it('opens an Apple write-review link', async () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      platform: 'MacIntel',
      maxTouchPoints: 0,
    })
    vi.spyOn(window, 'open').mockImplementation(open)
    await requestAppReview({
      requestReview: async () => undefined,
      appConfig: { store: { reviewUrl: 'https://apps.apple.com/app/id6814303783' } },
    })
    expect(open).toHaveBeenCalledWith(
      'https://apps.apple.com/app/id6814303783?action=write-review',
      '_blank',
      'noopener,noreferrer',
    )
  })

  it('opens the brand store for the shared mainland package', async () => {
    vi.spyOn(window, 'open').mockImplementation(open)
    const requestReview = vi.fn(async () => undefined)
    await requestAppReview({
      requestReview,
      appConfig: {
        store: {
          reviewKind: 'cn-oem',
          reviewUrl: 'https://play.google.com/store/apps/details?id=com.keepcape.reader',
        },
      },
    })
    expect(requestReview).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
  })

  it('opens the AppGallery review for the Harmony package', async () => {
    vi.spyOn(window, 'open').mockImplementation(open)
    const requestReview = vi.fn(async () => undefined)
    await requestAppReview({
      requestReview,
      appConfig: { store: { reviewKind: 'app-gallery', reviewUrl: 'https://example.com/review' } },
    })
    expect(requestReview).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
  })

  it('ignores a native review that cannot open', async () => {
    const requestReview = vi.fn(async () => {
      throw new Error('Store review is not available')
    })
    await expect(
      requestAppReview({
        requestReview,
        appConfig: { store: { reviewKind: 'app-gallery' } },
      }),
    ).resolves.toBeUndefined()
    await expect(
      requestAppReview({
        requestReview,
        appConfig: { store: { reviewKind: 'cn-oem' } },
      }),
    ).resolves.toBeUndefined()
  })

  it('opens the store URL when there is no native hook', async () => {
    vi.spyOn(window, 'open').mockImplementation(open)
    await requestAppReview({
      appConfig: { store: { reviewUrl: 'https://example.com/review' } },
    })
    expect(open).toHaveBeenCalledWith('https://example.com/review', '_blank', 'noopener,noreferrer')
  })
})
