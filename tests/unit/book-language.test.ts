import { describe, expect, it } from 'vitest'
import {
  canonicalizeDisplayLanguageCode,
  displayLanguageName,
  inferLanguageFromSample,
  isForeignBook,
  languageFamily,
  resolveBookLanguage,
} from '@/fulltext-translate/bookLanguage'

describe('languageFamily', () => {
  it('treats regional variants as the same family', () => {
    expect(languageFamily('en-US')).toBe('en')
    expect(languageFamily('en')).toBe('en')
    expect(languageFamily('zh-cn')).toBe('zh')
  })

  it('returns empty for missing codes', () => {
    expect(languageFamily('')).toBe('')
    expect(languageFamily(undefined)).toBe('')
  })
})

describe('isForeignBook', () => {
  it('is false when families match', () => {
    expect(isForeignBook('en-US', 'en')).toBe(false)
    expect(isForeignBook('zh-CN', 'zh-tw')).toBe(false)
  })

  it('is true when families differ', () => {
    expect(isForeignBook('en', 'zh-cn')).toBe(true)
    expect(isForeignBook('ja', 'en')).toBe(true)
  })

  it('is false when either language is missing', () => {
    expect(isForeignBook('', 'zh-cn')).toBe(false)
    expect(isForeignBook('en', '')).toBe(false)
    expect(isForeignBook(undefined, 'zh')).toBe(false)
  })
})

describe('inferLanguageFromSample / resolveBookLanguage', () => {
  it('prefers metadata over the sample', () => {
    expect(resolveBookLanguage('fr', 'This is enough latin text to look english.')).toBe('fr')
  })

  it('infers CJK or Latin when metadata is empty', () => {
    expect(inferLanguageFromSample('这是一段足够长的中文正文用来判断语种是否为中文。')).toBe('zh')
    expect(
      inferLanguageFromSample(
        'This sample has enough English words to infer a latin-script book language.',
      ),
    ).toBe('en')
  })

  it('returns undefined when the sample is too short', () => {
    expect(inferLanguageFromSample('Hi')).toBeUndefined()
    expect(resolveBookLanguage('  ', '')).toBeUndefined()
  })
})

describe('canonicalizeDisplayLanguageCode', () => {
  it('maps simplified Chinese variants to zh-cn', () => {
    expect(canonicalizeDisplayLanguageCode('zh')).toBe('zh-cn')
    expect(canonicalizeDisplayLanguageCode('zho')).toBe('zh-cn')
    expect(canonicalizeDisplayLanguageCode('zh-hans')).toBe('zh-cn')
    expect(canonicalizeDisplayLanguageCode('zh-cn')).toBe('zh-cn')
    expect(canonicalizeDisplayLanguageCode('zh-sg')).toBe('zh-cn')
    expect(canonicalizeDisplayLanguageCode('zh-hans-cn')).toBe('zh-cn')
  })

  it('maps traditional Chinese variants to zh-tw', () => {
    expect(canonicalizeDisplayLanguageCode('zh-hant')).toBe('zh-tw')
    expect(canonicalizeDisplayLanguageCode('zh-tw')).toBe('zh-tw')
    expect(canonicalizeDisplayLanguageCode('zh-hk')).toBe('zh-tw')
    expect(canonicalizeDisplayLanguageCode('zh-mo')).toBe('zh-tw')
    expect(canonicalizeDisplayLanguageCode('zh-hant-hk')).toBe('zh-tw')
  })

  it('maps ISO English and leaves other languages intact', () => {
    expect(canonicalizeDisplayLanguageCode('eng')).toBe('en')
    expect(canonicalizeDisplayLanguageCode('en-US')).toBe('en-us')
    expect(canonicalizeDisplayLanguageCode('ja-jp')).toBe('ja-jp')
    expect(canonicalizeDisplayLanguageCode('')).toBe('')
  })
})

describe('displayLanguageName', () => {
  const languages = [
    { code: 'zh-cn', title: 'Simplified Chinese', nativeTitle: '简体中文' },
    { code: 'en-us', title: 'English', nativeTitle: 'English' },
  ]

  it('prefers nativeTitle and matches canonical or family codes', () => {
    expect(displayLanguageName('zh-cn', languages)).toBe('简体中文')
    expect(displayLanguageName('zh', languages)).toBe('简体中文')
    expect(displayLanguageName('zh-hans', languages)).toBe('简体中文')
    expect(displayLanguageName('zho', languages)).toBe('简体中文')
    expect(displayLanguageName('EN_US', languages)).toBe('English')
  })

  it('does not cross-match simplified and traditional Chinese', () => {
    expect(displayLanguageName('zh-tw', languages)).not.toBe('简体中文')
    expect(displayLanguageName('zh-hant', languages)).not.toBe('简体中文')
    expect(displayLanguageName('zh-hk', languages)).not.toBe('简体中文')
  })

  it('uses script names instead of regions for Chinese Intl fallback', () => {
    for (const code of ['zh-cn', 'zh-hans', 'zho']) {
      const title = displayLanguageName(code, [], 'zh-cn')
      expect(title).toMatch(/简体|Simplified/i)
      expect(title).not.toMatch(/中国|China|台湾|Taiwan|香港|Hong Kong/i)
    }
    for (const code of ['zh-hant', 'zh-tw', 'zh-hk']) {
      const title = displayLanguageName(code, [], 'zh-cn')
      expect(title).toMatch(/繁体|繁體|Traditional/i)
      expect(title).not.toBe('简体中文')
      expect(title).not.toMatch(/中国|China|台湾|Taiwan|香港|Hong Kong/i)
    }
  })

  it('drops region from English Intl names', () => {
    expect(displayLanguageName('en-us', [], 'zh-cn')).not.toMatch(/美国|United States/i)
    expect(displayLanguageName('en-gb', [], 'zh-cn')).not.toMatch(/英国|United Kingdom|Britain/i)
    expect(displayLanguageName('en-us', [], 'zh-cn')).toMatch(/英语|English/i)
  })

  it('falls back to title when nativeTitle is missing or looks like a code', () => {
    expect(displayLanguageName('ja', [{ code: 'ja', title: '日本語' }])).toBe('日本語')
    expect(displayLanguageName('fr', [{ code: 'fr-fr', title: 'Français', nativeTitle: 'fr-fr' }])).toBe(
      'Français',
    )
  })

  it('never returns a raw BCP-47 code', () => {
    expect(displayLanguageName('zh-cn')).not.toMatch(/^zh([-_]cn)?$/i)
    expect(
      displayLanguageName('zz-zz', [{ code: 'zz-zz', title: 'zz-zz', nativeTitle: 'zz-zz' }]),
    ).not.toMatch(/^zz([-_]zz)?$/i)
    expect(displayLanguageName('')).toBe('')
  })
})
