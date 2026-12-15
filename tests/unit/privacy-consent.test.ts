import { describe, expect, it } from 'vitest'
import {
  PRIVACY_CONSENT_AGREED,
  PRIVACY_CONSENT_STORAGE_KEY,
  readPrivacyConsentAgreed,
  shouldShowPrivacyConsent,
  writePrivacyConsentAgreed,
} from '@/privacy/shouldShowPrivacyConsent'

const show = (languageCode: string, platform = 'android', agreed = false) =>
  shouldShowPrivacyConsent({ platform, languageCode, agreed })

describe('shouldShowPrivacyConsent', () => {
  it('asks for zh, zh-cn, and zh-hans on Android', () => {
    expect(show('zh')).toBe(true)
    expect(show('zh-CN')).toBe(true)
    expect(show('zh_cn')).toBe(true)
    expect(show('zh-Hans-CN')).toBe(true)
    expect(show('zh-hans')).toBe(true)
  })

  it('skips other languages', () => {
    expect(show('zh-SG')).toBe(false)
    expect(show('zh-TW')).toBe(false)
    expect(show('zh-Hant')).toBe(false)
    expect(show('zh-HK')).toBe(false)
    expect(show('en-US')).toBe(false)
  })

  it('asks for simplified Chinese on Harmony', () => {
    expect(show('zh', 'harmony')).toBe(true)
    expect(show('zh-CN', 'harmony')).toBe(true)
    expect(show('zh_cn', 'harmony')).toBe(true)
    expect(show('zh-Hans-CN', 'harmony')).toBe(true)
  })

  it('skips hosts that do not ask', () => {
    expect(show('zh-CN', 'ios')).toBe(false)
    expect(show('zh', 'web')).toBe(false)
  })

  it('skips Harmony for other languages and after agreement', () => {
    expect(show('en-US', 'harmony')).toBe(false)
    expect(show('zh-TW', 'harmony')).toBe(false)
    expect(show('zh-CN', 'harmony', true)).toBe(false)
  })

  it('skips after the user has agreed', () => {
    expect(show('zh-CN', 'android', true)).toBe(false)
    expect(show('zh', 'android', true)).toBe(false)
  })
})

describe('privacy consent storage', () => {
  it('reads only the agreed value', () => {
    const values = new Map<string, string>()
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value)
      },
    }
    expect(readPrivacyConsentAgreed(storage)).toBe(false)
    writePrivacyConsentAgreed(storage)
    expect(values.get(PRIVACY_CONSENT_STORAGE_KEY)).toBe(PRIVACY_CONSENT_AGREED)
    expect(readPrivacyConsentAgreed(storage)).toBe(true)
  })
})
