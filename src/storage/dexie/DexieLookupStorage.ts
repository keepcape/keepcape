import Dexie, { type Table } from 'dexie'
import type { StorageOrigin } from '../IStorage'
import type { ILookupStorage, StoredLookupMark } from '../ILookupStorage'
import { formatOwnerId, mergeById, ownerIdsForQuery } from '../ownerQuery'

type LookupRow = StoredLookupMark & { ownerId: string }
type LookupsTableSource = () => Table<LookupRow, [string, string]> | undefined

/**
 * IndexedDB {@link ILookupStorage} on the shared Dexie `lookups` object store.
 * `ownerId` is stored as `''` when omitted so compound indexes include every row.
 */
export class DexieLookupStorage implements ILookupStorage {
  constructor(private readonly getTable: LookupsTableSource) {}

  get = async (ownerId: string, markId: string): Promise<StoredLookupMark | undefined> => {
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

  put = async (ownerId: string, mark: StoredLookupMark, _from?: StorageOrigin): Promise<void> => {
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

  listByOwner = async (ownerId: string): Promise<StoredLookupMark[]> => {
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

  listByResource = async (ownerId: string, simpleId: string): Promise<StoredLookupMark[]> => {
    const table = this.getTable()
    const id = this.formatSimpleId(simpleId)
    if (!table || !id) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table.where('[ownerId+simpleId]').equals([owner, id]).toArray(),
      ),
    )
    return mergeById(groups, (item) => item.markId)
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
}
