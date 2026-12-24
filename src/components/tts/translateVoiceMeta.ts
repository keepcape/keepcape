import {
  EdgeMTPlatformName,
  TranslateInput,
  useTranslator,
  type AiTranslatorContextDeps,
} from '@/services/translator'
import type { TtsVoice } from '@/services/tts/TtsSettings'

export const getLocaleNameForTranslate = (localeName?: string) => {
  if (!localeName) {
    return ''
  }
  const match = localeName.match(/\(([^)]+)\)/)
  return match ? match[1].trim() : localeName
}

export const collectVoiceMetaTexts = (voices: Array<Pick<TtsVoice, 'gender' | 'localeName'>>) => {
  const texts: string[] = []
  for (const voice of voices) {
    if (voice.gender) {
      texts.push(voice.gender)
    }
    const localeName = getLocaleNameForTranslate(voice.localeName)
    if (localeName) {
      texts.push(localeName)
    }
  }
  return [...new Set(texts.filter(Boolean))]
}

export const buildVoiceMetaTranslateMap = (
  texts: string[],
  translated: Array<{ translatedContent?: string } | undefined>,
) => {
  const translateMap = new Map<string, string>()
  texts.forEach((text, index) => {
    const content = translated[index]?.translatedContent?.trim()
    if (content) {
      translateMap.set(text, content)
    }
  })
  return translateMap
}

export const translateVoiceMeta = async (
  deps: AiTranslatorContextDeps,
  voices: TtsVoice[],
  to: string,
) => {
  const texts = collectVoiceMetaTexts(voices)
  if (texts.length === 0 || !to) {
    return new Map<string, string>()
  }
  const translator = await useTranslator(deps, EdgeMTPlatformName)
  const input = new TranslateInput()
  input.to = to
  input.texts = texts
  const result = await translator.translateTo(input)
  return buildVoiceMetaTranslateMap(texts, result.outputs ?? [])
}
