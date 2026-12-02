import { Language } from '@foxycape/core/kernal'
import type { IKVStorage } from '@/storage/IKVStorage'
import {
  readResourceSettings,
  patchResourceSettings,
  type ResourceSettingsIds,
} from '@/storage/resourceSettings'
import {
  AiPlatformName,
  EdgeMTPlatformName,
  type ITranslator,
  type TranslateQuality,
} from '@/services/translator/ITranslator'
import {
  DEFAULT_TRANSLATION_STYLE_LEVEL,
  type FulltextTranslatePrefs,
  type TranslationDisplayMode,
  type TranslationStyleLevel,
} from './types'

export const FULLTEXT_TRANSLATE_PREFS_TABLE = 'fulltext-translate-prefs'
export const FULLTEXT_TRANSLATE_PREFS_KEY = 'default'

export type FulltextTranslatePrefsDeps = {
  kv: IKVStorage
  getTranslator: (type: string) => Promise<ITranslator>
  getUiLanguage: () => string
}

const isDisplayMode = (value: unknown): value is TranslationDisplayMode =>
  value === 'only-translation' || value === 'internal-comparison'

const isQuality = (value: unknown): value is TranslateQuality =>
  value === 'high' || value === 'low' || value === 'medium'

const isStyleLevel = (value: unknown): value is TranslationStyleLevel =>
  value === 'subtle' || value === 'standard' || value === 'strong'

const isPrefsRecord = (value: unknown): value is Partial<FulltextTranslatePrefs> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

export type FulltextPrefsBookRef = string | ResourceSettingsIds | undefined

const bookIdsOf = (book?: FulltextPrefsBookRef): ResourceSettingsIds => {
  if (!book) {
    return {}
  }
  if (typeof book === 'string') {
    return { simpleId: book.trim() || undefined }
  }
  return { simpleId: book.simpleId?.trim() || undefined }
}

export const createDefaultFulltextPrefs = (targetLanguage = 'en'): FulltextTranslatePrefs => ({
  enabled: false,
  type: EdgeMTPlatformName,
  targetLanguage,
  quality: 'low',
  translationDisplayMode: 'internal-comparison',
  translationStyleLevel: DEFAULT_TRANSLATION_STYLE_LEVEL,
})

const normalizePrefs = async (
  deps: FulltextTranslatePrefsDeps,
  stored: Partial<FulltextTranslatePrefs> | undefined,
  allowEnabled: boolean,
): Promise<FulltextTranslatePrefs> => {
  const type =
    stored?.type === AiPlatformName || stored?.type === EdgeMTPlatformName
      ? stored.type
      : EdgeMTPlatformName
  const uiLanguage = deps.getUiLanguage() || 'en'
  const translator = await deps.getTranslator(EdgeMTPlatformName)
  const languages = await translator.getLanguages(uiLanguage)
  const language = await translator.getLanguage(stored?.targetLanguage || uiLanguage, languages)
  return {
    enabled: allowEnabled && stored?.enabled === true,
    type,
    targetLanguage: language.code || 'en',
    quality: isQuality(stored?.quality) ? stored.quality : 'low',
    translationDisplayMode: isDisplayMode(stored?.translationDisplayMode)
      ? stored.translationDisplayMode
      : 'internal-comparison',
    translationStyleLevel: isStyleLevel(stored?.translationStyleLevel)
      ? stored.translationStyleLevel
      : DEFAULT_TRANSLATION_STYLE_LEVEL,
    offerDismissed: stored?.offerDismissed === true,
    aiQualityHintDismissed: stored?.aiQualityHintDismissed === true,
  }
}

export const shouldShowAiQualityHint = (
  prefs: Pick<FulltextTranslatePrefs, 'type' | 'aiQualityHintDismissed'>,
) => prefs.type !== AiPlatformName && prefs.aiQualityHintDismissed !== true

export const applyReadingTranslationStart = (
  prefs: FulltextTranslatePrefs,
  targetLanguage: string,
): FulltextTranslatePrefs => ({
  ...prefs,
  enabled: true,
  offerDismissed: false,
  translationDisplayMode: 'internal-comparison',
  targetLanguage,
})

export const applyConfirmedTranslationStart = (
  next: FulltextTranslatePrefs,
): FulltextTranslatePrefs => ({
  ...next,
  enabled: true,
})

export const loadFulltextTranslatePrefs = async (
  deps: FulltextTranslatePrefsDeps,
  book?: FulltextPrefsBookRef,
): Promise<FulltextTranslatePrefs> => {
  const bookIds = bookIdsOf(book)
  if (bookIds.simpleId) {
    const stored = await readResourceSettings(deps.kv, bookIds)
    if (isPrefsRecord(stored?.translation)) {
      return normalizePrefs(deps, stored.translation, true)
    }
  }
  const fallback = await deps.kv.get<Partial<FulltextTranslatePrefs>>(
    FULLTEXT_TRANSLATE_PREFS_TABLE,
    FULLTEXT_TRANSLATE_PREFS_KEY,
  )
  return normalizePrefs(deps, isPrefsRecord(fallback) ? fallback : undefined, false)
}

export const saveFulltextTranslatePrefs = async (
  deps: FulltextTranslatePrefsDeps,
  prefs: FulltextTranslatePrefs,
  book?: FulltextPrefsBookRef,
): Promise<void> => {
  const bookIds = bookIdsOf(book)
  if (bookIds.simpleId) {
    await patchResourceSettings(deps.kv, bookIds, 'translation', prefs)
  }
  const {
    offerDismissed: _offerDismissed,
    aiQualityHintDismissed: _aiQualityHintDismissed,
    ...globalPrefs
  } = prefs
  await deps.kv.set(FULLTEXT_TRANSLATE_PREFS_TABLE, FULLTEXT_TRANSLATE_PREFS_KEY, {
    ...globalPrefs,
    enabled: false,
  })
}

export const loadFulltextTranslateLanguages = async (
  deps: FulltextTranslatePrefsDeps,
): Promise<Language[]> => {
  const translator = await deps.getTranslator(EdgeMTPlatformName)
  return await translator.getLanguages(deps.getUiLanguage() || 'en')
}
