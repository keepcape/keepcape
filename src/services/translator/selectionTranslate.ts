import { Language } from '@foxycape/core/kernal'
import type { IKVStorage } from '@/storage/IKVStorage'
import {
  AiPlatformName,
  EdgeMTPlatformName,
  TranslateOptions,
  type ITranslator,
  type TranslateProgressCallback,
  type TranslateQuality,
} from './ITranslator'

export const TRANSLATE_PREFS_TABLE = 'translate-prefs'
export const TRANSLATE_PREFS_KEY = 'selection'

export type SelectionTranslatePrefs = {
  type: string
  targetLanguage: string
  quality?: TranslateQuality
}

export type SelectionTranslateResult = {
  translatedText: string
  platformId?: string
  model?: string
}

export type SelectionTranslateDeps = {
  kv: IKVStorage
  getTranslator: (type: string) => Promise<ITranslator>
  getUiLanguage: () => string
  getInuseModel: () => Promise<{ platformId: string; model: string }>
}

export const normalizeSourceText = (text: string): string =>
  (text ?? '').replace(/[\r\n\t]+/g, '\r\n').trim()

export const loadSelectionTranslatePrefs = async (
  deps: SelectionTranslateDeps,
): Promise<SelectionTranslatePrefs> => {
  const stored = await deps.kv.get<SelectionTranslatePrefs>(
    TRANSLATE_PREFS_TABLE,
    TRANSLATE_PREFS_KEY,
  )
  const type =
    stored?.type === AiPlatformName || stored?.type === EdgeMTPlatformName
      ? stored.type
      : EdgeMTPlatformName
  const uiLanguage = deps.getUiLanguage() || 'en'
  const translator = await deps.getTranslator(EdgeMTPlatformName)
  const languages = await translator.getLanguages(uiLanguage)
  const language = await translator.getLanguage(stored?.targetLanguage || uiLanguage, languages)
  const quality: TranslateQuality =
    stored?.quality === 'high' || stored?.quality === 'low' || stored?.quality === 'medium'
      ? stored.quality
      : 'medium'
  return {
    type,
    targetLanguage: language.code || 'en',
    quality,
  }
}

export const saveSelectionTranslatePrefs = async (
  deps: SelectionTranslateDeps,
  prefs: SelectionTranslatePrefs,
): Promise<void> => {
  await deps.kv.set(TRANSLATE_PREFS_TABLE, TRANSLATE_PREFS_KEY, prefs)
}

export const loadTranslateLanguages = async (deps: SelectionTranslateDeps): Promise<Language[]> => {
  const translator = await deps.getTranslator(EdgeMTPlatformName)
  return await translator.getLanguages(deps.getUiLanguage() || 'en')
}

export const executeSelectionTranslate = async (
  input: {
    sourceText: string
    type: string
    targetLanguage: string
    abortController?: AbortController
    onProgress?: TranslateProgressCallback
    options?: TranslateOptions
  },
  deps: SelectionTranslateDeps,
): Promise<SelectionTranslateResult> => {
  const source = normalizeSourceText(input.sourceText)
  if (!source) {
    return { translatedText: '' }
  }
  const targetLanguage = input.targetLanguage?.trim() ?? ''
  if (!targetLanguage || targetLanguage === 'auto') {
    throw new Error('Missing target language')
  }

  let platformId = ''
  let model = ''
  if (input.type === AiPlatformName) {
    const inuse = await deps.getInuseModel()
    platformId = inuse.platformId
    model = inuse.model
  }

  const translator = await deps.getTranslator(input.type)
  const options = Object.assign(new TranslateOptions(), input.options)
  options.type = input.type
  if (platformId) {
    options.platformId = platformId
  }
  if (model) {
    options.model = model
  }

  const result = await translator.translate(
    targetLanguage,
    [source],
    options,
    input.onProgress,
    input.abortController,
  )
  const translatedText = result.outputs?.[0]?.translatedContent?.trim() ?? ''
  if (!translatedText) {
    throw new Error('Translation has empty outputs.')
  }

  return {
    translatedText,
    platformId: result.platformId ?? platformId,
    model: result.model ?? model,
  }
}
