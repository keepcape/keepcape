export { useEdgeTranslator, type EdgeTranslatorContextDeps } from './useEdgeTranslator'
export { type AiTranslatorContextDeps, type GetAiTranslator } from './AiTranslatorContextDeps'
export { bindAiTranslatorReset, resetTranslatorCache, useTranslator } from './useTranslator'
export { EdgeTranslator, type EdgeTranslatorDeps } from './EdgeTranslator'
export {
  loadSelectionTranslatePrefs,
  loadTranslateLanguages,
  normalizeSourceText,
  executeSelectionTranslate,
  saveSelectionTranslatePrefs,
  TRANSLATE_PREFS_KEY,
  TRANSLATE_PREFS_TABLE,
  type SelectionTranslateDeps,
  type SelectionTranslatePrefs,
  type SelectionTranslateResult,
} from './selectionTranslate'
export type { ITranslateMarker, UpsertTranslateMarkerRecordInput } from './ITranslateMarker'
export {
  createTranslateMarker,
  registerTranslateMarkerFactory,
  type TranslateMarkerFactory,
  type TranslateMarkerFactoryContext,
} from './createTranslateMarker'
export {
  TranslateMarkStyleName,
  TranslateMarkType,
  buildTranslateMark,
  buildTranslateMarkFromMark,
  computeTranslateMarkId,
  findTranslateRecord,
  getTranslateRecordLanguageCode,
  removeTranslateRecord,
  serializeTranslateContentRange,
  toPersistableLanguage,
  translateMarkMatchesKeyword,
  upsertTranslateRecord,
  type TranslateAnchor,
  type TranslateMark,
  type TranslateRecord,
  type UpsertTranslateRecordInput,
} from './TranslateMark'
export { validateTranslateResult } from './validator'
export {
  AiPlatformName,
  EdgeMTPlatformName,
  isTranslateAbortError,
  serializeTranslateOptionsForCacheKey,
  throwIfTranslateAborted,
  TranlateLanguageMapping,
  TranslateInput,
  TranslateLanguage,
  TranslateOptions,
  TranslateOutput,
  TranslatePlatform,
  TranslateResult,
  type ITranslator,
  type TranslateProgressCallback,
  type TranslateProgressItem,
  type TranslateQuality,
} from './ITranslator'
