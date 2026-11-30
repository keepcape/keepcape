import Dexie, { type Table } from 'dexie'
import type { BookGlossary } from '@/fulltext-translate/glossary'
import { omitEmpty } from '@/lib/stringFormatter'
import type { IBookGlossaryStorage, StoredBookGlossary } from '../IBookGlossaryStorage'
import type { StorageOrigin } from '../IStorage'
import { formatOwnerId, mergeById, ownerIdsForQuery } from '../ownerQuery'

export type BookGlossaryRow = StoredBookGlossary & { ownerId: string }
type BookGlossaryTableSource = () => Table<BookGlossaryRow, [string, string, string]> | undefined

/** IndexedDB store for one glossary per book and target language. */
export class DexieBookGlossaryStorage implements IBookGlossaryStorage {
  constructor(private readonly getTable: BookGlossaryTableSource) {}

  get = async (ownerId: string, simpleId: string, to: string): Promise<StoredBookGlossary | undefined> => {
    const table = this.getTable()
    const id = omitEmpty(simpleId)
    const target = omitEmpty(to)
    if (!table || !id || !target) {
      return undefined
    }
    for (const owner of ownerIdsForQuery(ownerId)) {
      const row = await table.get([owner, id, target])
      if (row) {
        return row
      }
    }
    return undefined
  }

  save = async (ownerId: string, glossary: BookGlossary, _from?: StorageOrigin): Promise<void> => {
    const table = this.getTable()
    const id = omitEmpty(glossary.simpleId)
    const target = omitEmpty(glossary.to)
    if (!table || !id || !target) {
      return
    }
    await table.put({
      ...glossary,
      ownerId: formatOwnerId(ownerId),
      simpleId: id,
      to: target,
    })
  }

  delete = async (ownerId: string, simpleId: string, to: string, _from?: StorageOrigin): Promise<void> => {
    const table = this.getTable()
    const id = omitEmpty(simpleId)
    const target = omitEmpty(to)
    if (!table || !id || !target) {
      return
    }
    await table.delete([formatOwnerId(ownerId), id, target])
  }

  deleteByResource = async (ownerId: string, simpleId: string, _from?: StorageOrigin): Promise<void> => {
    const table = this.getTable()
    const id = omitEmpty(simpleId)
    if (!table || !id) {
      return
    }
    await table.where('[ownerId+simpleId]').equals([formatOwnerId(ownerId), id]).delete()
  }

  listByOwner = async (ownerId: string): Promise<StoredBookGlossary[]> => {
    const table = this.getTable()
    if (!table) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table
          .where('[ownerId+simpleId+to]')
          .between([owner, Dexie.minKey, Dexie.minKey], [owner, Dexie.maxKey, Dexie.maxKey])
          .toArray(),
      ),
    )
    return mergeById(groups, (item) => `${item.simpleId}:${item.to}`)
  }

  listByResource = async (ownerId: string, simpleId: string): Promise<StoredBookGlossary[]> => {
    const table = this.getTable()
    const id = omitEmpty(simpleId)
    if (!table || !id) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table.where('[ownerId+simpleId]').equals([owner, id]).toArray(),
      ),
    )
    return mergeById(groups, (item) => `${item.simpleId}:${item.to}`)
  }
}
