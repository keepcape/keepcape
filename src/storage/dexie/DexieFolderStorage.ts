import type { Table } from 'dexie'
import type { BookshelfFolder } from '@/bookshelf/types'
import type { IFolderStorage } from '../IFolderStorage'
import { formatOwnerId, mergeById, ownerIdsForQuery } from '../ownerQuery'
import { omitEmpty } from '@/lib/stringFormatter'

const ROOT_PARENT_KEY = ''

type FolderRow = {
  ownerId: string
  id: string
  parentId: string
  name: string
  sortOrder: number
  createDate?: number
  updateDate?: number
  serverTime?: Date | string | null
}

type FoldersTableSource = () => Table<FolderRow, [string, string]> | undefined

const createFolderId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `folder-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

const toRow = (ownerId: string, folder: Omit<BookshelfFolder, 'ownerId'> & { id: string }): FolderRow => ({
  ownerId: formatOwnerId(ownerId),
  id: folder.id,
  parentId: folder.parentId ?? ROOT_PARENT_KEY,
  name: folder.name,
  sortOrder: folder.sortOrder,
  createDate: folder.createDate,
  updateDate: folder.updateDate,
  serverTime: folder.serverTime,
})

const fromRow = (row: FolderRow): BookshelfFolder => ({
  id: row.id,
  ownerId: row.ownerId,
  parentId: omitEmpty(row.parentId) ?? null,
  name: row.name,
  sortOrder: row.sortOrder,
  createDate: row.createDate,
  updateDate: row.updateDate,
  serverTime: row.serverTime,
})

const compareFolders = (left: BookshelfFolder, right: BookshelfFolder) => {
  if (left.sortOrder !== right.sortOrder) {
    return left.sortOrder - right.sortOrder
  }
  return left.name.localeCompare(right.name)
}

/**
 * IndexedDB {@link IFolderStorage} on the shared Dexie `folders` object store.
 * Root folders store an empty `parentId` so the compound index stays queryable.
 */
export class DexieFolderStorage implements IFolderStorage {
  constructor(private readonly getTable: FoldersTableSource) {}

  add = async (
    ownerId: string,
    folder: Omit<BookshelfFolder, 'id' | 'ownerId'> & { id?: string },
  ): Promise<BookshelfFolder> => {
    const table = this.getTable()
    const name = folder.name.trim()
    if (!table || !name) {
      return {
        id: folder.id ?? '',
        ownerId: formatOwnerId(ownerId),
        parentId: folder.parentId ?? null,
        name,
        sortOrder: folder.sortOrder,
        createDate: folder.createDate,
        updateDate: folder.updateDate,
      }
    }
    const now = Date.now()
    const row = toRow(ownerId, {
      id: folder.id || createFolderId(),
      parentId: folder.parentId ?? null,
      name,
      sortOrder: folder.sortOrder,
      createDate: folder.createDate ?? now,
      updateDate: folder.updateDate ?? now,
    })
    await table.put(row)
    return fromRow(row)
  }

  get = async (ownerId: string, id: string): Promise<BookshelfFolder | undefined> => {
    const table = this.getTable()
    const folderId = omitEmpty(id)
    if (!table || !folderId) {
      return undefined
    }
    for (const owner of ownerIdsForQuery(ownerId)) {
      const row = await table.get([owner, folderId])
      if (row) {
        return fromRow(row)
      }
    }
    return undefined
  }

  list = async (ownerId: string): Promise<BookshelfFolder[]> => {
    const table = this.getTable()
    if (!table) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table.where('[ownerId+id]').between([owner, ''], [owner, '\uffff']).toArray(),
      ),
    )
    return mergeById(
      groups.map((group) => group.map(fromRow)),
      (item) => item.id,
    ).sort(compareFolders)
  }

  listByParent = async (ownerId: string, parentId: string | null): Promise<BookshelfFolder[]> => {
    const table = this.getTable()
    if (!table) {
      return []
    }
    const parentKey = parentId ?? ROOT_PARENT_KEY
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table.where('[ownerId+parentId]').equals([owner, parentKey]).toArray(),
      ),
    )
    return mergeById(
      groups.map((group) => group.map(fromRow)),
      (item) => item.id,
    ).sort(compareFolders)
  }

  update = async (ownerId: string, folder: BookshelfFolder): Promise<void> => {
    const table = this.getTable()
    if (!table || !folder.id) {
      return
    }
    const existing = await this.get(ownerId, folder.id)
    if (!existing) {
      return
    }
    const now = Date.now()
    await table.put(
      toRow(existing.ownerId ?? ownerId, {
        ...existing,
        ...folder,
        id: existing.id,
        name: folder.name.trim() || existing.name,
        updateDate: folder.updateDate ?? now,
      }),
    )
  }

  delete = async (ownerId: string, id: string): Promise<void> => {
    const table = this.getTable()
    const folderId = omitEmpty(id)
    if (!table || !folderId) {
      return
    }
    const existing = await this.get(ownerId, folderId)
    if (!existing) {
      return
    }
    await table.delete([formatOwnerId(existing.ownerId ?? ownerId), folderId])
  }
}
