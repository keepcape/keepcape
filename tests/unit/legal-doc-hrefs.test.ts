import { describe, expect, it } from 'vitest'
import { legalDocHrefs, resolveLegalDocLocale } from '@/user-center/legalDocHrefs'

describe('resolveLegalDocLocale', () => {
  it('maps simplified Chinese variants to zh', () => {
    expect(resolveLegalDocLocale('zh-cn')).toBe('zh')
    expect(resolveLegalDocLocale('zh-CN')).toBe('zh')
    expect(resolveLegalDocLocale('zh_cn')).toBe('zh')
    expect(resolveLegalDocLocale('zh')).toBe('zh')
  })

  it('maps other languages to en', () => {
    expect(resolveLegalDocLocale('en-us')).toBe('en')
    expect(resolveLegalDocLocale('en-US')).toBe('en')
    expect(resolveLegalDocLocale('zh-tw')).toBe('en')
  })
})

describe('legalDocHrefs', () => {
  it('uses Chinese document filenames for zh-cn', () => {
    expect(legalDocHrefs('zh-cn')).toEqual({
      privacyPolicy: 'https://cdn.tiefeiying.com/keepcape/docs/legal/privacy-zh.html',
      termsOfService: 'https://cdn.tiefeiying.com/keepcape/docs/legal/service-zh.html',
      membershipAgreement:
        'https://cdn.tiefeiying.com/keepcape/docs/legal/membership-service-agreement-zh.html',
      autoRenewal:
        'https://cdn.tiefeiying.com/keepcape/docs/legal/automatic-renewal-agreement-zh.html',
    })
  })

  it('uses English document filenames for other languages', () => {
    expect(legalDocHrefs('en-us')).toEqual({
      privacyPolicy: 'https://cdn.tiefeiying.com/keepcape/docs/legal/privacy-en.html',
      termsOfService: 'https://cdn.tiefeiying.com/keepcape/docs/legal/service-en.html',
      membershipAgreement:
        'https://cdn.tiefeiying.com/keepcape/docs/legal/membership-service-agreement-en.html',
      autoRenewal:
        'https://cdn.tiefeiying.com/keepcape/docs/legal/automatic-renewal-agreement-en.html',
    })
  })
})
