import type { CoverExtractStatus, DerivedReadStatus, ManualReadStatus, ResourceSource } from '@/resource'

export type {
  CoverExtractStatus,
  DocumentMetadata,
  ManualReadStatus,
  RecommendedBook,
  Resource,
  ResourceCover,
  ResourceSource,
} from '@/resource'
export { resourceKey } from '@/resource'

export type ResourceDetailEditType = 'abstract' | 'authorInfo' | 'backgroundInfo' | 'recommendedBooks'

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

export type BookshelfReadStatus = DerivedReadStatus | 'all'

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
