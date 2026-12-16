import { describe, expect, it } from 'vitest'
import { APP_CONFIG_DEFAULTS, mergeAppConfig, normalizeApiSettings } from '@/config/appConfig'

describe('normalizeApiSettings', () => {
  it('fills defaults and strips a trailing slash', () => {
    const settings = normalizeApiSettings(
      {
        endPoint: 'https://gw-test.tiefeiying.com/',
        appId: 2,
        serverIsSuppurtCamelcase: true,
      },
      {
        appVersion: '1.2.3',
        getSecret: async () => 'secret',
      },
    )
    expect(settings.endPoint).toBe('https://gw-test.tiefeiying.com')
    expect(settings.appId).toBe('2')
    expect(settings.apiVersion).toBe('1.0')
    expect(settings.appVersion).toBe('1.2.3')
    expect(settings.camelcase).toBe(true)
    expect(settings.serverIsSupportCamelcase).toBe(true)
    expect(settings.enableWasm).toBe(true)
  })
})

describe('mergeAppConfig', () => {
  it('does not invent a google fonts api key when the overlay omits it', () => {
    const merged = mergeAppConfig(APP_CONFIG_DEFAULTS, {
      apiSettings: { endPoint: 'https://gw.example.com' },
    })
    expect(merged.fonts?.google?.apiKey).toBeUndefined()
    expect(merged.apiSettings?.endPoint).toBe('https://gw.example.com')
  })

  it('lets remote fonts.google.apiKey override the default', () => {
    const merged = mergeAppConfig(APP_CONFIG_DEFAULTS, {
      fonts: { google: { apiKey: 'remote-key', appId: '123' } },
    })
    expect(merged.fonts?.google?.apiKey).toBe('remote-key')
    expect(merged.fonts?.google?.appId).toBe('123')
  })

  it('keeps a configured google fonts api key when the overlay is blank', () => {
    const merged = mergeAppConfig(
      { fonts: { google: { apiKey: 'local-key' } } },
      { fonts: { google: { apiKey: '   ', appId: '123' } } },
    )
    expect(merged.fonts?.google?.apiKey).toBe('local-key')
    expect(merged.fonts?.google?.appId).toBe('123')
  })

  it('deep-merges nested groups instead of replacing them', () => {
    const merged = mergeAppConfig(
      {
        oauth: {
          google: { webClientId: 'web-client' },
          weixin: { appId: 'wx' },
        },
        payment: {
          platforms: ['alipay'],
          paypal: { clientId: 'old', environment: 'https://www.sandbox.paypal.com' },
        },
      },
      {
        oauth: {
          google: { iosClientId: 'ios' },
        },
        payment: {
          platforms: ['paypal'],
          paypal: { clientId: 'new' },
        },
      },
    )
    expect(merged.oauth?.google).toEqual({
      webClientId: 'web-client',
      iosClientId: 'ios',
    })
    expect(merged.oauth?.weixin?.appId).toBe('wx')
    expect(merged.payment?.platforms).toEqual(['paypal'])
    expect(merged.payment?.paypal).toEqual({
      clientId: 'new',
      environment: 'https://www.sandbox.paypal.com',
    })
  })

  it('merges store.reviewUrl from a production overlay', () => {
    const merged = mergeAppConfig(APP_CONFIG_DEFAULTS, {
      store: { reviewUrl: 'https://play.google.com/store/apps/details?id=com.keepcape.reader' },
    })
    expect(merged.store?.reviewUrl).toBe(
      'https://play.google.com/store/apps/details?id=com.keepcape.reader',
    )
  })

  it('merges store.reviewKind from a production overlay', () => {
    const merged = mergeAppConfig(APP_CONFIG_DEFAULTS, {
      store: { reviewKind: 'cn-oem' },
    })
    expect(merged.store?.reviewKind).toBe('cn-oem')
  })

  it('merges the AppGallery review kind', () => {
    const merged = mergeAppConfig(APP_CONFIG_DEFAULTS, {
      store: { reviewKind: 'app-gallery' },
    })
    expect(merged.store?.reviewKind).toBe('app-gallery')
  })
})
