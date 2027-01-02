export { FULLTEXT_TRANSLATE_DIR } from './fulltextPaths'
export type { IStorage, StorageOrigin } from './IStorage'
export { DataStorageOptions } from './IStorage'
export type { IKVStorage } from './IKVStorage'
export type { SyncMeta, Syncable } from './SyncMeta'
export type { IMarkStorage, PagingMarks, StoredMark } from './IMarkStorage'
export type { IResourceStorage } from './IResourceStorage'
export type { IFolderStorage } from './IFolderStorage'
export type { IImageSizeStorage, StoredImageSizes } from './IImageSizeStorage'
export type { ICoverStorage, ResourceCover } from './ICoverStorage'
export { FileCoverStorage } from './FileCoverStorage'
export type { DeletedItemRow, IDeletedItemStorage } from './IDeletedItemStorage'
export type {
  ITranslateStorage,
  PagingTranslates,
  StoredTranslateMark,
} from './ITranslateStorage'
export type { IExplainStorage, StoredExplainMark } from './IExplainStorage'
export type {
  IFulltextTranslationStorage,
  StoredFulltextTranslation,
} from './IFulltextTranslationStorage'
export type {
  ILlmChatStorage,
  LlmLastChat,
  PagingLlmChats,
  StoredLlmChat,
  StoredLlmLastChat,
  StoredLlmMessage,
} from './ILlmChatStorage'
export type {
  ISegmentSummaryStorage,
  SegmentSummaryStatusFilter,
  StoredSegmentSummary,
} from './ISegmentSummaryStorage'
export { WebStorage } from './WebStorage'
export type { IReadingProgressStore, StoredReadingProgress } from './IReadingProgressStore'
export type { IReadingBackgroundStorage, ReadingBackground, StoredReadingBackground } from './IReadingBackgroundStorage'
export type { IBookGlossaryStorage, StoredBookGlossary } from './IBookGlossaryStorage'
export { bindReadingProgress } from './bindReadingProgress'
export type { IReadingProgressPort, TouchLastReadInput } from './bindReadingProgress'
export { applyStoredReadingProgress } from './applyStoredReadingProgress'
export type {
  ReadingSessionRecord,
  ReadingSessionSpan,
  ResumeHookText,
  SerializedLocation,
} from './readingSession'
export { bindFormatSettings } from './bindFormatSettings'
export { FORMAT_SETTINGS_TABLE } from './formatSettingsTable'
