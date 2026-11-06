import type { BookshelfFolder } from '@/bookshelf/types'
import type { StorageOrigin } from './IStorage'

export type { BookshelfFolder }

export type IFolderStorage = {
  add: (
    ownerId: string,
    folder: Omit<BookshelfFolder, 'id' | 'ownerId'> & { id?: string },
  ) => Promise<BookshelfFolder>
  get: (ownerId: string, id: string) => Promise<BookshelfFolder | undefined>
  list: (ownerId: string) => Promise<BookshelfFolder[]>
  listByParent: (ownerId: string, parentId: string | null) => Promise<BookshelfFolder[]>
  update: (ownerId: string, folder: BookshelfFolder, from?: StorageOrigin) => Promise<void>
  delete: (ownerId: string, id: string, from?: StorageOrigin) => Promise<void>
}
