import type { TtsVoice } from '@/services/tts/TtsSettings'
import { isMultilingualVoice } from './voiceDisplay'

export type TtsVoiceGroup = {
  title: string
  items: TtsVoice[]
}

const normalizeLang = (code: string) => (code ?? '').toLowerCase().replaceAll('_', '-')

const languageFamily = (code: string) => normalizeLang(code).split('-')[0] ?? ''

const matchesLanguageFamily = (voiceLang: string, language: string) => {
  const family = languageFamily(language)
  if (!family) {
    return false
  }
  const lang = normalizeLang(voiceLang)
  return lang === family || lang.startsWith(`${family}-`)
}

export const getVoicesForLanguage = (
  language: string,
  voices: TtsVoice[],
  exclude: Set<string>,
): { voices: TtsVoice[]; usedNames: Set<string> } => {
  const lang = normalizeLang(language)
  const exactMatch = voices.filter((item) => normalizeLang(item.lang ?? '') === lang)
  const prefixMatch = voices.filter((item) => matchesLanguageFamily(item.lang ?? '', language))
  const result: TtsVoice[] = []
  const usedNames = new Set<string>()
  const addToResult = (list: TtsVoice[]) => {
    for (const voice of list) {
      if (!exclude.has(voice.name) && !usedNames.has(voice.name)) {
        usedNames.add(voice.name)
        result.push(voice)
      }
    }
  }
  addToResult(exactMatch)
  addToResult(prefixMatch)
  return { voices: result, usedNames }
}

export const languageFamilyTitle = (code: string, displayLocale: string) => {
  const family = languageFamily(code)
  if (!family) {
    return code
  }
  try {
    return new Intl.DisplayNames([displayLocale || 'en'], { type: 'language' }).of(family) || family
  } catch {
    return family
  }
}

const withCount = (title: string, count: number) => `${title} ${count}`

export const groupTtsVoices = (input: {
  voices: TtsVoice[]
  uiLanguage: string
  deviceLanguage: string
  otherTitle?: string
}): TtsVoiceGroup[] => {
  const uiLanguage = (input.uiLanguage ?? '').trim()
  const deviceLanguage = (input.deviceLanguage ?? '').trim()
  const groups: TtsVoiceGroup[] = []
  const usedNames = new Set<string>()

  const firstGroup = getVoicesForLanguage(uiLanguage, input.voices, usedNames)
  for (const name of firstGroup.usedNames) {
    usedNames.add(name)
  }
  if (firstGroup.voices.length > 0) {
    groups.push({
      title: withCount(languageFamilyTitle(uiLanguage, uiLanguage), firstGroup.voices.length),
      items: firstGroup.voices,
    })
  }

  if (deviceLanguage && normalizeLang(deviceLanguage) !== normalizeLang(uiLanguage)) {
    const secondGroup = getVoicesForLanguage(deviceLanguage, input.voices, usedNames)
    for (const name of secondGroup.usedNames) {
      usedNames.add(name)
    }
    if (secondGroup.voices.length > 0) {
      groups.push({
        title: withCount(languageFamilyTitle(deviceLanguage, uiLanguage), secondGroup.voices.length),
        items: secondGroup.voices,
      })
    }
  }

  const otherTitle = (input.otherTitle ?? '').trim()
  if (otherTitle) {
    const otherVoices = input.voices.filter(
      (voice) => isMultilingualVoice(voice) && !usedNames.has(voice.name),
    )
    if (otherVoices.length > 0) {
      groups.push({
        title: withCount(otherTitle, otherVoices.length),
        items: otherVoices,
      })
    }
  }

  return groups
}
