import { describe, expect, it } from 'vitest'
import { groupTtsVoices } from '@/services/tts/ui/groupTtsVoices'
import type { TtsVoice } from '@/services/tts/TtsSettings'

const voice = (name: string, lang: string): TtsVoice => ({
  name,
  lang,
  displayName: name,
})

describe('groupTtsVoices', () => {
  const voices = [
    voice('en-US-Jenny', 'en-US'),
    voice('en-AU-Natasha', 'en-AU'),
    voice('en-GB-Sonia', 'en-GB'),
    voice('zh-CN-Xiaoxiao', 'zh-CN'),
    voice('zh-TW-HsiaoChen', 'zh-TW'),
    voice('ja-JP-Nanami', 'ja-JP'),
  ]

  it('keeps only UI and device language groups, matching region then language prefix', () => {
    const groups = groupTtsVoices({
      voices,
      uiLanguage: 'en-us',
      deviceLanguage: 'zh-cn',
    })

    expect(groups.map((group) => group.title)).toEqual([
      'English 3',
      'Chinese 2',
    ])
    expect(groups[0]?.items.map((item) => item.name)).toEqual([
      'en-US-Jenny',
      'en-AU-Natasha',
      'en-GB-Sonia',
    ])
    expect(groups[1]?.items.map((item) => item.name)).toEqual([
      'zh-CN-Xiaoxiao',
      'zh-TW-HsiaoChen',
    ])
  })

  it('uses a single group when UI and device share the same language', () => {
    const groups = groupTtsVoices({
      voices,
      uiLanguage: 'en-us',
      deviceLanguage: 'en-AU',
    })

    expect(groups).toHaveLength(1)
    expect(groups[0]?.title).toBe('English 3')
  })

  it('puts unmatched multilingual voices in the other group', () => {
    const groups = groupTtsVoices({
      voices: [
        ...voices,
        voice('zh-CN-XiaoxiaoMultilingualNeural', 'zh-CN'),
        voice('en-US-AvaMultilingualNeural', 'en-US'),
      ],
      uiLanguage: 'zh-cn',
      deviceLanguage: 'ja-jp',
      otherTitle: '其他',
    })

    expect(groups.map((group) => group.title)).toEqual([
      '中文 3',
      '日语 1',
      '其他 1',
    ])
    expect(groups[0]?.items.map((item) => item.name)).toContain('zh-CN-XiaoxiaoMultilingualNeural')
    expect(groups[1]?.items.map((item) => item.name)).toEqual(['ja-JP-Nanami'])
    expect(groups[2]?.items.map((item) => item.name)).toEqual(['en-US-AvaMultilingualNeural'])
  })

  it('titles groups with the language name in the UI locale', () => {
    const groups = groupTtsVoices({
      voices,
      uiLanguage: 'zh-cn',
      deviceLanguage: 'en-us',
    })

    expect(groups.map((group) => group.title)).toEqual([
      '中文 2',
      '英语 3',
    ])
  })
})
