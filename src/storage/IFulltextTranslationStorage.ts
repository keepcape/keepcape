import type { TextTranslateSegment } from './models/fulltextTranslation'
import type { StorageOrigin } from './IStorage'
import type { Syncable } from './SyncMeta'

export type StoredFulltextTranslation = Syncable<{
  cacheKey: string
  simpleId: string
  /** Chapter document URL. Empty for table-of-contents rows so compound indexes include them. */
  docUrl: string
  /** Target language. */
  to: string
  /** Translator platform, e.g. edgemt or ai. */
  type: string
  /** `text` for chapter body, `toc` for the table of contents. */
  contentType: string
  platformId: string
  model: string
  /** Translation body. Chapter keys are line indexes; table-of-contents keys are nav point keys. */
  segments: TextTranslateSegment[]
}>

/**
 * Query methods also include rows stored with empty `ownerId` so pre-login
 * translations remain visible after sign-in. When the same cacheKey exists under
 * both owners, the signed-in row wins.
 */
export interface IFulltextTranslationStorage {
  get: (ownerId: string, cacheKey: string) => Promise<StoredFulltextTranslation | undefined>
  put: (ownerId: string, row: StoredFulltextTranslation, from?: StorageOrigin) => Promise<void>
  delete: (ownerId: string, cacheKey: string, from?: StorageOrigin) => Promise<void>
  listByOwner: (ownerId: string) => Promise<StoredFulltextTranslation[]>
  listByResource: (ownerId: string, simpleId: string) => Promise<StoredFulltextTranslation[]>
  listByResourceAndUrl: (
    ownerId: string,
    simpleId: string,
    docUrl: string,
  ) => Promise<StoredFulltextTranslation[]>
  listByResourceAndLanguage: (
    ownerId: string,
    simpleId: string,
    to: string,
  ) => Promise<StoredFulltextTranslation[]>
  listByResourceAndType: (
    ownerId: string,
    simpleId: string,
    type: string,
  ) => Promise<StoredFulltextTranslation[]>
  listByResourceAndContentType: (
    ownerId: string,
    simpleId: string,
    contentType: string,
  ) => Promise<StoredFulltextTranslation[]>
}
