import Dexie, { type Collection, type Table } from 'dexie'
import { translateMarkMatchesKeyword } from '@/services/translator/TranslateMark'
import type { DataSearchOptions, StorageOrigin } from '../IStorage'
import type { ITranslateStorage, PagingTranslates, StoredTranslateMark } from '../ITranslateStorage'
import { formatOwnerId, mergeById, ownerIdsForQuery } from '../ownerQuery'

type TranslateRow = StoredTranslateMark & { ownerId: string }
type TranslatesTableSource = () => Table<TranslateRow, [string, string]> | undefined
type TranslatesCollection = Collection<TranslateRow, [string, string]>

/**
 * IndexedDB {@link ITranslateStorage} on the shared Dexie `translates` object store.
 * `ownerId` and `url` are stored as `''` when omitted so compound indexes include every row.
 */
export class DexieTranslateStorage implements ITranslateStorage {
  constructor(private readonly getTable: TranslatesTableSource) {}

  get = async (ownerId: string, markId: string): Promise<StoredTranslateMark | undefined> => {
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

  put = async (ownerId: string, mark: StoredTranslateMark, _from?: StorageOrigin): Promise<void> => {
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
      results: mark.results ?? [],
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

  listByOwner = async (ownerId: string): Promise<StoredTranslateMark[]> => {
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

  listByResource = async (ownerId: string, simpleId: string): Promise<StoredTranslateMark[]> => {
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
  ): Promise<StoredTranslateMark[]> => {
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

  search = async (
    options: DataSearchOptions,
    simpleId?: string,
    url?: string,
  ): Promise<PagingTranslates> => {
    const empty: PagingTranslates = { marks: [], total: 0 }
    const table = this.getTable()
    if (!table) {
      return empty
    }
    const formattedSimpleId = this.formatSimpleId(simpleId)
    if (simpleId != null && simpleId !== '' && !formattedSimpleId) {
      return empty
    }
    const hasUrl = url != null
    const formattedUrl = hasUrl ? this.formatUrl(url) : ''
    const needle = options.keyword?.trim().toLowerCase() ?? ''
    const needsCursorFilter = needle || (hasUrl && !formattedSimpleId)
    const matchesFilters = (item: TranslateRow) => {
      if (hasUrl && !formattedSimpleId && this.formatUrl(item.url) !== formattedUrl) {
        return false
      }
      if (needle && !translateMarkMatchesKeyword(item, needle)) {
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
        )
        if (needsCursorFilter) {
          query = query.filter(matchesFilters)
        }
        return query.toArray()
      }),
    )
    const rows = mergeById(groups, (item) => item.markId)
    rows.sort(this.compareRecency)
    const total = rows.length
    const size = options.pageSize > 0 ? Math.floor(options.pageSize) : 0
    if (size === 0) {
      return { marks: [], total }
    }
    const currentPage = options.page > 0 ? Math.floor(options.page) : 1
    const start = (currentPage - 1) * size
    return { marks: rows.slice(start, start + size), total }
  }

  private openOwnerCollection = (
    table: Table<TranslateRow, [string, string]>,
    ownerId: string,
    simpleId: string | undefined,
    url: string | undefined,
  ): TranslatesCollection => {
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
    return table
      .where('[ownerId+markId]')
      .between([owner, Dexie.minKey], [owner, Dexie.maxKey])
  }

  private compareRecency = (left: StoredTranslateMark, right: StoredTranslateMark) => {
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
