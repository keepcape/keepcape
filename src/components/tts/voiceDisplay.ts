import type { TtsVoice } from '@/services/tts/TtsSettings'

export type VoiceGender = 'male' | 'female'

export const formatVoiceTitle = (title?: string) => {
  if (!title) {
    return ''
  }
  return title.split('(Natural)')[0].trim().replace(/Multilingual/gi, '').trim()
}

export const getVoiceGender = (gender?: string): VoiceGender | null => {
  if (!gender) {
    return null
  }
  const value = gender.toLowerCase().trim()
  if (/^(male|man|masculine|男)/.test(value) || value.includes('男性')) {
    return 'male'
  }
  if (/^(female|woman|feminine|女)/.test(value) || value.includes('女性')) {
    return 'female'
  }
  return null
}

export const isMultilingualVoice = (voice: TtsVoice) =>
  voice.name.toLowerCase().includes('multilingual')
  || (voice.displayName ?? '').toLowerCase().includes('multilingual')
