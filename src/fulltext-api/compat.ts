import type { TranslationDisplayMode } from '@/storage/models/fulltextTranslation'

export type FulltextTextSource = 'original' | 'translation'

export type FulltextTextScope = {
  includeTags?: string[]
  ignoreTags?: string[]
}

export type FulltextCompatContext = {
  getDisplayMode: () => TranslationDisplayMode
  isEnabled: () => boolean
  getPreferTranslationText: () => boolean
}

export const resolveFulltextTextSource = (
  enabled: boolean,
  mode: TranslationDisplayMode,
  preferTranslation: boolean,
): FulltextTextSource => {
  if (!enabled) {
    return 'original'
  }
  if (mode === 'only-translation') {
    return 'translation'
  }
  return preferTranslation ? 'translation' : 'original'
}

export const resolveFulltextTextSourceFromContext = (
  fulltext: FulltextCompatContext,
): FulltextTextSource =>
  resolveFulltextTextSource(
    fulltext.isEnabled(),
    fulltext.getDisplayMode(),
    fulltext.getPreferTranslationText(),
  )

export const canChooseFulltextTranslationText = (
  enabled: boolean,
  mode: TranslationDisplayMode,
): boolean => enabled && mode === 'internal-comparison'

export const getFulltextTextScope = (
  enabled: boolean,
  mode: TranslationDisplayMode,
  preferTranslation: boolean,
): FulltextTextScope =>
  resolveFulltextTextSource(enabled, mode, preferTranslation) === 'translation'
    ? { includeTags: ['mt'] }
    : { ignoreTags: ['mt'] }

export const getFulltextTextScopeFromContext = (fulltext: FulltextCompatContext): FulltextTextScope =>
  getFulltextTextScope(
    fulltext.isEnabled(),
    fulltext.getDisplayMode(),
    fulltext.getPreferTranslationText(),
  )

export const getFulltextIgnoreTags = (
  enabled: boolean,
  mode: TranslationDisplayMode,
  preferTranslation: boolean,
): string[] => getFulltextTextScope(enabled, mode, preferTranslation).ignoreTags ?? []

export const getFulltextIgnoreTagsFromContext = (fulltext: FulltextCompatContext): string[] =>
  getFulltextTextScopeFromContext(fulltext).ignoreTags ?? []
