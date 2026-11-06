import { describe, expect, it } from 'vitest'
import {
  buildVoiceMetaTranslateMap,
  collectVoiceMetaTexts,
  getLocaleNameForTranslate,
} from '@/services/tts/ui/translateVoiceMeta'

describe('translateVoiceMeta', () => {
  it('extracts the parenthetical locale for translation', () => {
    expect(getLocaleNameForTranslate('Chinese (Mainland)')).toBe('Mainland')
    expect(getLocaleNameForTranslate('English (United States)')).toBe('United States')
    expect(getLocaleNameForTranslate('Japanese')).toBe('Japanese')
    expect(getLocaleNameForTranslate('')).toBe('')
  })

  it('collects unique gender and locale texts', () => {
    expect(collectVoiceMetaTexts([
      { gender: 'Female', localeName: 'Chinese (Mainland)' },
      { gender: 'Male', localeName: 'Chinese (Mainland)' },
      { gender: 'Female', localeName: 'Japanese' },
    ])).toEqual(['Female', 'Mainland', 'Male', 'Japanese'])
  })

  it('maps source texts to translated content', () => {
    const map = buildVoiceMetaTranslateMap(
      ['Female', 'Mainland'],
      [{ translatedContent: '女性' }, { translatedContent: '中国大陆' }],
    )
    expect(map.get('Female')).toBe('女性')
    expect(map.get('Mainland')).toBe('中国大陆')
  })
})
