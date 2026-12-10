import Dexie, { type Collection, type Table } from 'dexie'
import { markMatchesKeyword } from '@/services/mark/Mark'
import type { MarkType } from '@/services/mark/types'
import type { DataSearchOptions, StorageOrigin } from '../IStorage'
import type { IMarkStorage, PagingMarks, StoredMark } from '../IMarkStorage'
import { formatOwnerId, mergeById, ownerIdsForQuery } from '../ownerQuery'

type MarkRow = StoredMark & { ownerId: string }
type MarksTableSource = () => Table<MarkRow, [string, string]> | undefined
type MarksCollection = Collection<MarkRow, [string, string]>

/**
 * IndexedDB {@link IMarkStorage} on the shared Dexie `marks` object store.
 * `ownerId` and `url` are stored as `''` when omitted so compound indexes include every row.
 * IndexedDB skips index entries when a key path is `undefined`.
 */
export class DexieMarkStorage implements IMarkStorage {
  constructor(private readonly getTable: MarksTableSource) {}

  get = async (ownerId: string, markId: string): Promise<StoredMark | undefined> => {
    const table = this.getTable()
    const id = this.formatMarkId(markId)
    if (!table || !id) {
      return undefined
    }
    for (const owner of ownerIdsForQuery(ownerId)) {
      const row = await table.get([owner, id])
      if (row) {
        return row
      }
    }
    return undefined
  }

  put = async (ownerId: string, mark: StoredMark, _from?: StorageOrigin): Promise<void> => {
    const table = this.getTable()
    const id = this.formatMarkId(mark?.markId)
    const simpleId = this.formatSimpleId(mark?.simpleId)
    if (!table || !id || !simpleId) {
      return
    }
    await table.put({
      ...mark,
      ownerId: formatOwnerId(ownerId),
      markId: id,
      simpleId,
      url: this.formatUrl(mark.url),
      serverTime: mark.serverTime,
    })
  }

  delete = async (ownerId: string, markId: string, _from?: StorageOrigin): Promise<void> => {
    const table = this.getTable()
    const id = this.formatMarkId(markId)
    if (!table || !id) {
      return
    }
    await table.delete([formatOwnerId(ownerId), id])
  }

  listByOwner = async (ownerId: string): Promise<StoredMark[]> => {
    const table = this.getTable()
    if (!table) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table
          .where('[ownerId+markId]')
          .between([owner, Dexie.minKey], [owner, Dexie.maxKey])
          .toArray(),
      ),
    )
    return mergeById(groups, (item) => item.markId)
  }

  listByResource = async (ownerId: string, simpleId: string): Promise<StoredMark[]> => {
    const table = this.getTable()
    const id = this.formatSimpleId(simpleId)
    if (!table || !id) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table
          .where('[ownerId+simpleId+url]')
          .between([owner, id, Dexie.minKey], [owner, id, Dexie.maxKey])
          .toArray(),
      ),
    )
    return mergeById(groups, (item) => item.markId)
  }

  listByResourceAndUrl = async (
    ownerId: string,
    simpleId: string,
    url: string,
  ): Promise<StoredMark[]> => {
    const table = this.getTable()
    const id = this.formatSimpleId(simpleId)
    if (!table || !id) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table
          .where('[ownerId+simpleId+url]')
          .equals([owner, id, this.formatUrl(url)])
          .toArray(),
      ),
    )
    return mergeById(groups, (item) => item.markId)
  }

  listByType = async (ownerId: string, type: MarkType): Promise<StoredMark[]> => {
    const table = this.getTable()
    if (!table || type == null || type === '') {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table.where('[ownerId+type]').equals([owner, type]).toArray(),
      ),
    )
    return mergeById(groups, (item) => item.markId)
  }

  search = async (
    options: DataSearchOptions,
    simpleId?: string,
    url?: string,
    type?: MarkType,
  ): Promise<PagingMarks> => {
    const empty: PagingMarks = { marks: [], total: 0 }
    const table = this.getTable()
    if (!table) {
      return empty
    }
    const formattedSimpleId = this.formatSimpleId(simpleId)
    if (simpleId != null && simpleId !== '' && !formattedSimpleId) {
      return empty
    }
    const hasUrl = url != null
    const hasType = type != null && type !== ''
    const formattedUrl = hasUrl ? this.formatUrl(url) : ''
    const needle = options.keyword?.trim().toLowerCase() ?? ''
    const needsCursorFilter =
      needle || (hasType && !!formattedSimpleId) || (hasUrl && !formattedSimpleId)
    const matchesFilters = (item: MarkRow) => {
      if (hasType && formattedSimpleId && item.type !== type) {
        return false
      }
      if (hasUrl && !formattedSimpleId && this.formatUrl(item.url) !== formattedUrl) {
        return false
      }
      if (needle && !markMatchesKeyword(item, needle)) {
        return false
      }
      return true
    }
    const groups = await Promise.all(
      ownerIdsForQuery(options.ownerId).map((owner) => {
        let query = this.openOwnerCollection(
          table,
          owner,
          formattedSimpleId,
          hasUrl ? url : undefined,
          hasType ? type : undefined,
        )
        if (needsCursorFilter) {
          query = query.filter(matchesFilters)
        }
        return query.toArray()
      }),
    )
    const rows = mergeById(groups, (item) => item.markId)
    rows.sort(this.compareMarkRecency)
    const total = rows.length
    const size = options.pageSize > 0 ? Math.floor(options.pageSize) : 0
    if (size === 0) {
      return { marks: [], total }
    }
    const currentPage = options.page > 0 ? Math.floor(options.page) : 1
    const start = (currentPage - 1) * size
    return { marks: rows.slice(start, start + size), total }
  }

  /**
   * IndexedDB cannot index substring `includes`. Owner / book / type use
   * compound indexes; keyword is applied with Collection.filter() on the IDB cursor.
   */
  private openOwnerCollection = (
    table: Table<MarkRow, [string, string]>,
    ownerId: string,
    simpleId: string | undefined,
    url: string | undefined,
    type: MarkType | undefined,
  ): MarksCollection => {
    const owner = formatOwnerId(ownerId)
    if (simpleId && url != null) {
      return table
        .where('[ownerId+simpleId+url]')
        .equals([owner, simpleId, this.formatUrl(url)])
    }
    if (simpleId) {
      return table
        .where('[ownerId+simpleId+url]')
        .between([owner, simpleId, Dexie.minKey], [owner, simpleId, Dexie.maxKey])
    }
    if (type) {
      return table.where('[ownerId+type]').equals([owner, type])
    }
    return table
      .where('[ownerId+markId]')
      .between([owner, Dexie.minKey], [owner, Dexie.maxKey])
  }

  private compareMarkRecency = (left: StoredMark, right: StoredMark) => {
    const leftTime = left.updatedAt || left.createdAt || 0
    const rightTime = right.updatedAt || right.createdAt || 0
    if (leftTime !== rightTime) {
      return rightTime - leftTime
    }
    return (left.markId ?? '').localeCompare(right.markId ?? '')
  }

  private formatMarkId = (markId: string | undefined): string | undefined => {
    if (markId == null || markId === '' || markId === 'undefined') {
      return undefined
    }
    return markId
  }

  private formatSimpleId = (simpleId: string | undefined): string | undefined => {
    if (simpleId == null || simpleId === '' || simpleId === 'undefined') {
      return undefined
    }
    return simpleId
  }

  private formatUrl = (url: string | undefined): string => url ?? ''
}
