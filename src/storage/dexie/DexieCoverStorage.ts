import type { Table } from 'dexie'
import type { ResourceCover } from '@/resource'
import type { ICoverStorage } from '../ICoverStorage'
import { readCoverHash } from '../coverFiles'
import { formatOwnerId, ownerIdsForQuery } from '../ownerQuery'
import { omitEmpty } from '@/lib/stringFormatter'

type CoverRow = ResourceCover & { ownerId: string; simpleId: string }
type CoversTableSource = () => Table<CoverRow, [string, string]> | undefined

/**
 * IndexedDB {@link ICoverStorage} on the shared Dexie `covers` object store.
 */
export class DexieCoverStorage implements ICoverStorage {
  constructor(private readonly getTable: CoversTableSource) {}

  get = async (ownerId: string, simpleId: string): Promise<ResourceCover | undefined> => {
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

  getHash = async (ownerId: string, simpleId: string) => {
    const row = await this.get(ownerId, simpleId)
    return (await readCoverHash(row?.customCover)) ?? readCoverHash(row?.cover)
  }

  put = async (ownerId: string, record: ResourceCover): Promise<void> => {
    const table = this.getTable()
    const simpleId = omitEmpty(record?.simpleId)
    if (!table || !simpleId) {
      return
    }
    const owner = formatOwnerId(ownerId)
    const row: CoverRow = {
      ownerId: owner,
      simpleId,
    }
    if (record.cover) {
      row.cover = record.cover
    }
    if (record.customCover) {
      row.customCover = record.customCover
    }
    await table.put(row)
  }

  delete = async (ownerId: string, simpleId: string): Promise<void> => {
    const table = this.getTable()
    const id = omitEmpty(simpleId)
    if (!table || !id) {
      return
    }
    await table.delete([formatOwnerId(ownerId), id])
  }

  /** Raw rows for cover file cleanup. Not part of {@link ICoverStorage}. */
  listAll = async (): Promise<CoverRow[]> => {
    const table = this.getTable()
    if (!table) {
      return []
    }
    return table.toArray()
  }
}
