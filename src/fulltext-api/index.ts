export type {
  FulltextCompatContext,
  FulltextTextScope,
  FulltextTextSource,
} from './compat'
export {
  canChooseFulltextTranslationText,
  getFulltextIgnoreTags,
  getFulltextIgnoreTagsFromContext,
  getFulltextTextScope,
  getFulltextTextScopeFromContext,
  resolveFulltextTextSource,
  resolveFulltextTextSourceFromContext,
} from './compat'
export type {
  BookGlossaryPorts,
  FulltextCachePorts,
  FulltextTranslatePrefsHost,
  FulltextTranslateRuntimeDeps,
  ReadingOrientationPorts,
} from './ports'
export type { TranslationDisplayMode } from '@/storage/models/fulltextTranslation'
