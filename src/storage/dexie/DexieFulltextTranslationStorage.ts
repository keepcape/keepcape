import Dexie, { type Table } from 'dexie'
import type { StorageOrigin } from '../IStorage'
import type {
  IFulltextTranslationStorage,
  StoredFulltextTranslation,
} from '../IFulltextTranslationStorage'
import { formatOwnerId, mergeById, ownerIdsForQuery } from '../ownerQuery'

export type FulltextTranslationRow = StoredFulltextTranslation & { ownerId: string }
type FulltextTranslationsTableSource = () => Table<FulltextTranslationRow, [string, string]> | undefined

/**
 * IndexedDB {@link IFulltextTranslationStorage} on the shared Dexie `fulltextTranslations` store.
 * `ownerId`, `docUrl`, `to`, `type`, `platformId` and `model` are stored as `''` when omitted
 * so compound indexes include every row. IndexedDB skips index entries when a key path is `undefined`.
 */
export class DexieFulltextTranslationStorage implements IFulltextTranslationStorage {
  constructor(private readonly getTable: FulltextTranslationsTableSource) {}

  get = async (
    ownerId: string,
    cacheKey: string,
  ): Promise<StoredFulltextTranslation | undefined> => {
    const table = this.getTable()
    const id = this.formatCacheKey(cacheKey)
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

  put = async (
    ownerId: string,
    row: StoredFulltextTranslation,
    _from?: StorageOrigin,
  ): Promise<void> => {
    const table = this.getTable()
    const id = this.formatCacheKey(row?.cacheKey)
    const simpleId = this.formatSimpleId(row?.simpleId)
    const contentType = this.formatContentType(row?.contentType)
    if (!table || !id || !simpleId || !contentType) {
      return
    }
    await table.put({
      ownerId: formatOwnerId(ownerId),
      cacheKey: id,
      simpleId,
      docUrl: this.formatText(row.docUrl),
      to: this.formatText(row.to),
      type: this.formatText(row.type),
      contentType,
      platformId: this.formatText(row.platformId),
      model: this.formatText(row.model),
      segments: row.segments ?? [],
      serverTime: row.serverTime,
    })
  }

  delete = async (ownerId: string, cacheKey: string, _from?: StorageOrigin): Promise<void> => {
    const table = this.getTable()
    const id = this.formatCacheKey(cacheKey)
    if (!table || !id) {
      return
    }
    await table.delete([formatOwnerId(ownerId), id])
  }

  listByOwner = async (ownerId: string): Promise<StoredFulltextTranslation[]> => {
    const table = this.getTable()
    if (!table) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table
          .where('[ownerId+cacheKey]')
          .between([owner, Dexie.minKey], [owner, Dexie.maxKey])
          .toArray(),
      ),
    )
    return mergeById(groups, (item) => item.cacheKey)
  }

  listByResource = async (
    ownerId: string,
    simpleId: string,
  ): Promise<StoredFulltextTranslation[]> => {
    const table = this.getTable()
    const id = this.formatSimpleId(simpleId)
    if (!table || !id) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table
          .where('[ownerId+simpleId+docUrl]')
          .between([owner, id, Dexie.minKey], [owner, id, Dexie.maxKey])
          .toArray(),
      ),
    )
    return mergeById(groups, (item) => item.cacheKey)
  }

  listByResourceAndUrl = async (
    ownerId: string,
    simpleId: string,
    docUrl: string,
  ): Promise<StoredFulltextTranslation[]> => {
    const table = this.getTable()
    const id = this.formatSimpleId(simpleId)
    if (!table || !id) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table
          .where('[ownerId+simpleId+docUrl]')
          .equals([owner, id, this.formatText(docUrl)])
          .toArray(),
      ),
    )
    return mergeById(groups, (item) => item.cacheKey)
  }

  listByResourceAndLanguage = async (
    ownerId: string,
    simpleId: string,
    to: string,
  ): Promise<StoredFulltextTranslation[]> => {
    const table = this.getTable()
    const id = this.formatSimpleId(simpleId)
    const language = this.formatText(to)
    if (!table || !id || !language) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table.where('[ownerId+simpleId+to]').equals([owner, id, language]).toArray(),
      ),
    )
    return mergeById(groups, (item) => item.cacheKey)
  }

  listByResourceAndType = async (
    ownerId: string,
    simpleId: string,
    type: string,
  ): Promise<StoredFulltextTranslation[]> => {
    const table = this.getTable()
    const id = this.formatSimpleId(simpleId)
    const platform = this.formatText(type)
    if (!table || !id || !platform) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table.where('[ownerId+simpleId+type]').equals([owner, id, platform]).toArray(),
      ),
    )
    return mergeById(groups, (item) => item.cacheKey)
  }

  listByResourceAndContentType = async (
    ownerId: string,
    simpleId: string,
    contentType: string,
  ): Promise<StoredFulltextTranslation[]> => {
    const table = this.getTable()
    const id = this.formatSimpleId(simpleId)
    const formatted = this.formatContentType(contentType)
    if (!table || !id || !formatted) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table.where('[ownerId+simpleId+contentType]').equals([owner, id, formatted]).toArray(),
      ),
    )
    return mergeById(groups, (item) => item.cacheKey)
  }

  private formatCacheKey = (cacheKey: string | undefined): string | undefined => {
    if (cacheKey == null || cacheKey === '' || cacheKey === 'undefined') {
      return undefined
    }
    return cacheKey
  }

  private formatSimpleId = (simpleId: string | undefined): string | undefined => {
    if (simpleId == null || simpleId === '' || simpleId === 'undefined') {
      return undefined
    }
    return simpleId
  }

  private formatContentType = (contentType: string | undefined): string | undefined => {
    if (contentType == null || contentType === '' || contentType === 'undefined') {
      return undefined
    }
    return contentType
  }

  private formatText = (value: string | undefined): string => value ?? ''
}
