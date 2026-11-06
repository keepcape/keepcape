import { describe, expect, it } from 'vitest'
import { resolveLookupSpeakVoice } from '@/fulltext-translate/unstuck/speakLookup'

describe('resolveLookupSpeakVoice', () => {
  it('uses the voice saved for this book', () => {
    expect(resolveLookupSpeakVoice({
      bookVoice: { voiceName: 'ja-JP-NanamiNeural', lang: 'ja-JP' },
      ttsVoice: { voiceName: 'en-GB-SoniaNeural', lang: 'en-GB' },
    })).toEqual({ voiceName: 'ja-JP-NanamiNeural', lang: 'ja-JP' })
  })

  it('uses the current reading voice when the book has none', () => {
    expect(resolveLookupSpeakVoice({
      ttsVoice: { voiceName: 'en-GB-SoniaNeural', lang: 'en-GB' },
    })).toEqual({ voiceName: 'en-GB-SoniaNeural', lang: 'en-GB' })
  })

  it('ignores a blank saved voice and uses the reading voice', () => {
    expect(resolveLookupSpeakVoice({
      bookVoice: { voiceName: '  ', lang: 'ja-JP' },
      ttsVoice: { voiceName: 'zh-CN-XiaoxiaoNeural', lang: 'zh-CN' },
    })).toEqual({ voiceName: 'zh-CN-XiaoxiaoNeural', lang: 'zh-CN' })
  })

  it('uses the default voice when neither source is set', () => {
    expect(resolveLookupSpeakVoice({})).toEqual({
      voiceName: 'en-US-AvaMultilingualNeural',
      lang: 'en-us',
    })
  })
})
