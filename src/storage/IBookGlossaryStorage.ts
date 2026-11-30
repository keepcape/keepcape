import type { BookGlossary } from '@/fulltext-translate/glossary'
import type { StorageOrigin } from './IStorage'
import type { Syncable } from './SyncMeta'

export type StoredBookGlossary = Syncable<BookGlossary>

/**
 * One row per book and target language. Queries also include rows stored
 * with empty `ownerId` so a glossary written before login is still found.
 */
export type IBookGlossaryStorage = {
  get: (ownerId: string, simpleId: string, to: string) => Promise<StoredBookGlossary | undefined>
  save: (ownerId: string, glossary: BookGlossary, from?: StorageOrigin) => Promise<void>
  delete: (ownerId: string, simpleId: string, to: string, from?: StorageOrigin) => Promise<void>
  deleteByResource: (ownerId: string, simpleId: string, from?: StorageOrigin) => Promise<void>
  listByOwner: (ownerId: string) => Promise<StoredBookGlossary[]>
  listByResource: (ownerId: string, simpleId: string) => Promise<StoredBookGlossary[]>
}
