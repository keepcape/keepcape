export type {
  FulltextTranslatePrefs,
  ITextTranslator,
  TextTranslateDocProgress,
  TextTranslateOptions,
  TextTranslateResult,
  TextTranslateSegment,
  TranslationDisplayMode,
  TranslationStyleLevel,
} from './types'
export {
  DEFAULT_TRANSLATION_STYLE_LEVEL,
  FULLTEXT_GLOSSARY_CHANGE,
  FULLTEXT_TOC_TRANSLATE_CHANGE,
} from './types'
export type { BookGlossary, BookGlossaryEntry } from './glossary'
export {
  FULLTEXT_TRANSLATE_PREFS_KEY,
  FULLTEXT_TRANSLATE_PREFS_TABLE,
  applyConfirmedTranslationStart,
  applyReadingTranslationStart,
  createDefaultFulltextPrefs,
  shouldShowAiQualityHint,
  loadFulltextTranslateLanguages,
  loadFulltextTranslatePrefs,
  saveFulltextTranslatePrefs,
} from './prefs'
export {
  canonicalizeDisplayLanguageCode,
  displayLanguageName,
  inferLanguageFromSample,
  isForeignBook,
  languageFamily,
  resolveBookLanguage,
} from './bookLanguage'
export type { LanguageNameSource } from './bookLanguage'
export { createFulltextPrefsHostDeps } from './createFulltextPrefsHostDeps'
export { canCreateTextTranslator, createTextTranslator, registerTextTranslatorFactory } from './createTextTranslator'
export type { TextTranslatorFactory } from './createTextTranslator'
export { prepareFulltextPreprocessIfEnabled } from './prepareFulltextPreprocess'
export { FulltextTranslateController } from './FulltextTranslateController'
export type { FulltextTranslateControllerOptions } from './FulltextTranslateController'
export type { FulltextCompatContext, FulltextTextScope, FulltextTextSource } from './compat/types'
export {
  canChooseFulltextTranslationText,
  getFulltextIgnoreTags,
  getFulltextIgnoreTagsFromContext,
  getFulltextTextScope,
  getFulltextTextScopeFromContext,
  resolveFulltextTextSource,
  resolveFulltextTextSourceFromContext,
} from './compat/types'
