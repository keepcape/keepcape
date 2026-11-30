import Dexie, { type Table } from 'dexie'
import { omitEmpty } from '@/lib/stringFormatter'
import type { StorageOrigin } from '../IStorage'
import type { IReadingBackgroundStorage, ReadingBackground, StoredReadingBackground } from '../IReadingBackgroundStorage'
import { formatOwnerId, mergeById, ownerIdsForQuery } from '../ownerQuery'

export type ReadingBackgroundRow = StoredReadingBackground & { ownerId: string }
type ReadingBackgroundTableSource = () => Table<ReadingBackgroundRow, [string, string]> | undefined

/** IndexedDB store for one reading-background row per book. */
export class DexieReadingBackgroundStorage implements IReadingBackgroundStorage {
  constructor(private readonly getTable: ReadingBackgroundTableSource) {}

  get = async (ownerId: string, simpleId: string): Promise<StoredReadingBackground | undefined> => {
    const table = this.getTable()
    const id = omitEmpty(simpleId)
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

  save = async (ownerId: string, row: ReadingBackground, _from?: StorageOrigin): Promise<void> => {
    const table = this.getTable()
    const id = omitEmpty(row.simpleId)
    if (!table || !id) {
      return
    }
    await table.put({
      ...row,
      ownerId: formatOwnerId(ownerId),
      simpleId: id,
    })
  }

  delete = async (ownerId: string, simpleId: string, _from?: StorageOrigin): Promise<void> => {
    const table = this.getTable()
    const id = omitEmpty(simpleId)
    if (!table || !id) {
      return
    }
    await table.delete([formatOwnerId(ownerId), id])
  }

  listByOwner = async (ownerId: string): Promise<StoredReadingBackground[]> => {
    const table = this.getTable()
    if (!table) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table
          .where('[ownerId+simpleId]')
          .between([owner, Dexie.minKey], [owner, Dexie.maxKey])
          .toArray(),
      ),
    )
    return mergeById(groups, (item) => item.simpleId)
  }
}
