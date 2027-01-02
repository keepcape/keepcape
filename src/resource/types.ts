import type { Progress } from '@foxycape/core/kernal'
import type { FileHandle } from '@/fileVisitor/IFileVisitor'

export type ResourceSource = 'local' | 'googledrive' | 'onedrive' | 'dropbox' | 'baidu' | 'opds'

export type RecommendedBook = {
  title: string
  author: string
  introduction: string
}

/** Bibliographic and AI-enriched book metadata. */
export type DocumentMetadata = {
  title?: string
  author?: string
  /** Publication date from file metadata, as original text. */
  issueDate?: string
  publisher?: string
  /** AI-generated summary. */
  abstract?: string
  /** Resource score, 1–10. */
  score?: number
  additionalInfo?: string
  tags?: string[]
  authorInfo?: string
  backgroundInfo?: string
  recommendedBooks?: RecommendedBook[]
}

/** User override for bookshelf status. Takes precedence over progress / lastReadDate. */
export type ManualReadStatus = 'unread' | 'read'

export type CoverExtractStatus = 'pending' | 'done' | 'failed'

export type Resource = DocumentMetadata & {
  id?: number
  /** Full-file SHA-1 left on the shelf by an older official upload. */
  resourceId?: string
  /**
   * Sampled file identity and bookshelf sync key.
   * Files up to 3MB use a full MD5. Larger files use the first, middle, and last 1MB plus the byte length.
   *
   * Used for import dedup (`ownerId` + `simpleId`), the `[ownerId+simpleId]` index,
   * the write gate in `DexieResourceStorage.add`, and merging rows across owner ids.
   */
  simpleId?: string
  ownerId?: string
  from?: ResourceSource
  customFileId?: string
  fileName?: string
  extension?: string
  size?: number
  handle?: FileHandle
  /**
   * Original http(s) link for a downloaded book. Kept on this device only.
   * Opening the book downloads it again when the cached file is gone.
   */
  sourceUrl?: string
  /**
   * Whether {@link handle} points at a private copy written by {@link IFileImporter}
   * (OPFS or app cache). Deleting the shelf item removes that copy only.
   */
  opfs?: boolean
  importDate?: number
  updateDate?: number
  /** Last time this book was opened or progress changed. */
  lastReadDate?: number
  progress?: number
  /** Full reader progress. Its `location` restores the reading position on open. */
  readingProgress?: Progress
  /**
   * Manual read-status override. Does not change reading location or progress.
   * When set, {@link deriveReadStatus} uses this instead of progress / lastReadDate.
   */
  manualReadStatus?: ManualReadStatus
  /**
   * Per-book cloud-sync override.
   * `false` always excludes the book. `true` always includes it.
   * Missing follows the sync scope: included for “all books”, excluded for “selected books”.
   */
  allowSync?: boolean
  /** Accumulated reading time in seconds. */
  duration?: number
  /** Bookshelf folder id. Missing means uncategorized. */
  folderId?: string
  /**
   * Cover extract state. Missing / `pending` means the book still needs a cover pass.
   * `done` includes books that have no cover. `failed` means 3 extract errors.
   */
  coverStatus?: CoverExtractStatus
  coverErrorCount?: number
  /** AI-extracted metadata. Manual fields on {@link Resource} take precedence. */
  aiMetadata?: DocumentMetadata
  /** Consecutive AI metadata extract errors. */
  aiExtractErrorCount?: number
  /** Cover CDN URL after a successful OSS upload. */
  remoteCover?: string
  /** Book bytes in the current sync storage: `files/{sha1 prefix}/{sha1}`. */
  filePath?: string
  /** Cover bytes in the current sync storage: `covers/{sha1 prefix}/{sha1}`. */
  coverPath?: string
  /** Legacy official OSS resource id. New sync does not read it. */
  remoteResourceId?: string
  /**
   * The sync task confirmed this file is on the current sync backend.
   * Not an official package id and not an import source id.
   */
  fileSynced?: boolean
  /**
   * Last official OSS id removed to free space. Kept until one metadata push
   * so other devices stop treating the file as available.
   */
  revokedRemoteResourceId?: string
  serverTime?: Date | string | null
}

export type ResourceCover = {
  ownerId?: string
  simpleId: string
  /** `data:` URL of the extracted 250×250 cover. */
  cover?: string
  /** `data:` URL of a user-supplied 250×250 cover. Displayed first when present. */
  customCover?: string
}

export const resourceKey = (resource: Pick<Resource, 'simpleId'>) => resource.simpleId ?? ''

/** The book file is stored in the current sync storage. */
export const hasSyncedFile = (resource: Pick<Resource, 'filePath'> | null | undefined) =>
  Boolean(resource?.filePath?.trim())
