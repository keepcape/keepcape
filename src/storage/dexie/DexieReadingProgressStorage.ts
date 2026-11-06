import Dexie, { type Table } from 'dexie'
import type { Progress } from '@foxycape/core/kernal'
import type { StorageOrigin } from '../IStorage'
import type { IReadingProgressStore, StoredReadingProgress } from '../IReadingProgressStore'
import { formatOwnerId, mergeById, ownerIdsForQuery } from '../ownerQuery'
import { omitEmpty } from '@/lib/stringFormatter'

export type ReadingProgressRow = StoredReadingProgress & { ownerId: string }
type ReadingProgressTableSource = () => Table<ReadingProgressRow, [string, string]> | undefined

/**
 * IndexedDB {@link IReadingProgressStore} on the shared Dexie `readingprogress` object store.
 */
export class DexieReadingProgressStorage implements IReadingProgressStore {
  constructor(private readonly getTable: ReadingProgressTableSource) {}

  get = async (ownerId: string, simpleId: string): Promise<StoredReadingProgress | undefined> => {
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

  save = async (
    ownerId: string,
    simpleId: string,
    progress: Progress,
    _from?: StorageOrigin,
  ): Promise<void> => {
    const table = this.getTable()
    const id = omitEmpty(simpleId)
    if (!table || !id || !progress) {
      return
    }
    const row: ReadingProgressRow = {
      ...progress,
      ownerId: formatOwnerId(ownerId),
      simpleId: id,
    }
    await table.put(row)
  }

  delete = async (ownerId: string, simpleId: string, _from?: StorageOrigin): Promise<void> => {
    const table = this.getTable()
    const id = omitEmpty(simpleId)
    if (!table || !id) {
      return
    }
    await table.delete([formatOwnerId(ownerId), id])
  }

  listByOwner = async (ownerId: string): Promise<StoredReadingProgress[]> => {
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
