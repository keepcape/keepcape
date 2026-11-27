import type { FileHandle } from '@/fileVisitor'

export type ResourceSource = 'local' | 'googledrive' | 'onedrive' | 'dropbox' | 'baidu' | 'opds'

export type RecommendedBook = {
  title: string
  author: string
  introduction: string
}

export type ResourceDetailEditType = 'abstract' | 'authorInfo' | 'backgroundInfo' | 'recommendedBooks'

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
  /** Official OSS resource id after a successful content upload. */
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

export type CoverExtractStatus = 'pending' | 'done' | 'failed'

/**
 * In-memory bookshelf row. Enough for filter, sort, folder counts, stats, and cards.
 * Fat fields (`handle`, `aiMetadata`, long AI text) stay on {@link Resource} in IndexedDB.
 */
export type BookshelfItem = {
  id?: number
  simpleId?: string
  resourceId?: string
  customFileId?: string
  fileName?: string
  title?: string
  author?: string
  folderId?: string
  from?: ResourceSource
  progress?: number
  lastReadDate?: number
  importDate?: number
  updateDate?: number
  manualReadStatus?: ManualReadStatus
  allowSync?: boolean
  duration?: number
  publisher?: string
  issueDate?: string
  abstract?: string
  extension?: string
  size?: number
  coverStatus?: CoverExtractStatus
  coverErrorCount?: number
  /** Cover CDN URL after a successful OSS upload. */
  remoteCover?: string
  /** Official OSS resource id after a successful content upload. */
  remoteResourceId?: string
  /**
   * The sync task confirmed this file is on the current sync backend.
   * Not an official package id and not an import source id.
   */
  fileSynced?: boolean
}

export type ResourceCover = {
  ownerId?: string
  simpleId: string
  /** `data:` URL of the extracted 250×250 cover. */
  cover?: string
  /** `data:` URL of a user-supplied 250×250 cover. Displayed first when present. */
  customCover?: string
}

export type ImportProgress = {
  current: number
  total: number
  fileName: string
}

export type SetAllowSyncResult = {
  ok: boolean
  freedBytes: number
}

export type MarkAllowSyncResult = {
  count: number
  freedBytes: number
  failed: number
}

export type BookshelfDisplayMode = 'grid' | 'list'

export type BookshelfSortField =
  | 'lastReadDate'
  | 'importDate'
  | 'progress'
  | 'fileName'
  | 'title'

export type BookshelfSortType = 'asc' | 'desc'

export type BookshelfReadStatus = 'all' | 'unread' | 'reading' | 'read'

export type BookshelfShelfFilter = BookshelfReadStatus | 'synced' | 'unsynced' | 'recent'

export type BookshelfFolder = {
  id: string
  ownerId?: string
  parentId: string | null
  name: string
  sortOrder: number
  createDate?: number
  updateDate?: number
  serverTime?: Date | string | null
}

export const ALL_FOLDER_ID = 'all'
export const UNCATEGORIZED_FOLDER_ID = 'uncategorized'

export type ResourceItemMenuAnchor = {
  type: 'more'
  rect: DOMRect
}

export const resourceKey = (resource: Pick<BookshelfItem, 'simpleId'>) =>
  resource.simpleId ?? ''
