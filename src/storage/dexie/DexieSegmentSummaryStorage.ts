import Dexie, { type Table } from 'dexie'
import type { Segment } from '@/ai/summary/types'
import type {
  ISegmentSummaryStorage,
  SegmentSummaryStatusFilter,
  StoredSegmentSummary,
} from '../ISegmentSummaryStorage'
import { formatOwnerId, mergeById, ownerIdsForQuery } from '../ownerQuery'

/**
 * IndexedDB cannot use boolean as an index key. Persist 0/1 so
 * `[ownerId+simpleId+isFinished]` / `isError` compound indexes include every row.
 */
export type StatusFlag = 0 | 1

export type SegmentSummaryRow = Omit<StoredSegmentSummary, 'isFinished' | 'isError'> & {
  isFinished: StatusFlag
  isError: StatusFlag
}

type SegmentSummariesTableSource = () => Table<SegmentSummaryRow, [string, string, string]> | undefined

const toStatusFlag = (value: boolean | undefined): StatusFlag => (value === true ? 1 : 0)

const toStored = (row: SegmentSummaryRow): StoredSegmentSummary => ({
  ...row,
  id: row.segmentId,
  isFinished: row.isFinished === 1,
  isError: row.isError === 1,
})

/**
 * IndexedDB {@link ISegmentSummaryStorage} on the shared Dexie `segmentSummaries` store.
 * `ownerId` is stored as `''` when omitted so compound indexes include every row.
 */
export class DexieSegmentSummaryStorage implements ISegmentSummaryStorage {
  constructor(private readonly getTable: SegmentSummariesTableSource) {}

  get = async (
    ownerId: string,
    simpleId: string,
    segmentId: string,
  ): Promise<StoredSegmentSummary | undefined> => {
    const table = this.getTable()
    const book = this.formatSimpleId(simpleId)
    const id = this.formatSegmentId(segmentId)
    if (!table || !book || !id) {
      return undefined
    }
    for (const owner of ownerIdsForQuery(ownerId)) {
      const row = await table.get([owner, book, id])
      if (row) {
        return toStored(row)
      }
    }
    return undefined
  }

  put = async (ownerId: string, segment: Segment): Promise<void> => {
    const table = this.getTable()
    const book = this.formatSimpleId(segment?.simpleId)
    const id = this.formatSegmentId(segment?.id)
    if (!table || !book || !id) {
      return
    }
    await table.put({
      ...segment,
      ownerId: formatOwnerId(ownerId),
      simpleId: book,
      segmentId: id,
      id,
      isFinished: toStatusFlag(segment.isFinished),
      isError: toStatusFlag(segment.isError),
      sequence: segment.sequence ?? 0,
    })
  }

  listByOwner = async (ownerId: string): Promise<StoredSegmentSummary[]> => {
    const table = this.getTable()
    if (!table) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table
          .where('[ownerId+simpleId+segmentId]')
          .between([owner, '', ''], [owner, '\uffff', '\uffff'], true, true)
          .toArray(),
      ),
    )
    return this.mergeAndSort(groups)
  }

  listByResource = async (ownerId: string, simpleId: string): Promise<StoredSegmentSummary[]> => {
    const table = this.getTable()
    const book = this.formatSimpleId(simpleId)
    if (!table || !book) {
      return []
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) =>
        table
          .where('[ownerId+simpleId+sequence]')
          .between([owner, book, Dexie.minKey], [owner, book, Dexie.maxKey])
          .toArray(),
      ),
    )
    return this.mergeAndSort(groups)
  }

  listByStatus = async (
    ownerId: string,
    simpleId: string,
    status: SegmentSummaryStatusFilter,
  ): Promise<StoredSegmentSummary[]> => {
    const table = this.getTable()
    const book = this.formatSimpleId(simpleId)
    if (!table || !book) {
      return []
    }
    const hasFinished = status.isFinished != null
    const hasError = status.isError != null
    if (!hasFinished && !hasError) {
      return this.listByResource(ownerId, book)
    }
    const groups = await Promise.all(
      ownerIdsForQuery(ownerId).map((owner) => {
        if (hasFinished) {
          return table
            .where('[ownerId+simpleId+isFinished]')
            .equals([owner, book, toStatusFlag(status.isFinished)])
            .toArray()
        }
        return table
          .where('[ownerId+simpleId+isError]')
          .equals([owner, book, toStatusFlag(status.isError)])
          .toArray()
      }),
    )
    const rows = this.mergeAndSort(groups)
    if (hasFinished && hasError) {
      return rows.filter((item) => item.isError === status.isError)
    }
    return rows
  }

  delete = async (ownerId: string, simpleId: string, segmentId: string): Promise<void> => {
    const table = this.getTable()
    const book = this.formatSimpleId(simpleId)
    const id = this.formatSegmentId(segmentId)
    if (!table || !book || !id) {
      return
    }
    await table.delete([formatOwnerId(ownerId), book, id])
  }

  deleteByResource = async (ownerId: string, simpleId: string): Promise<void> => {
    const table = this.getTable()
    const book = this.formatSimpleId(simpleId)
    if (!table || !book) {
      return
    }
    const owner = formatOwnerId(ownerId)
    await table
      .where('[ownerId+simpleId+segmentId]')
      .between([owner, book, Dexie.minKey], [owner, book, Dexie.maxKey])
      .delete()
  }

  private mergeAndSort = (groups: SegmentSummaryRow[][]): StoredSegmentSummary[] => {
    const rows = mergeById(groups, (item) => `${item.simpleId}\0${item.segmentId}`).map(toStored)
    rows.sort(this.compareSequence)
    return rows
  }

  private compareSequence = (left: StoredSegmentSummary, right: StoredSegmentSummary) => {
    const missing = Number.MAX_SAFE_INTEGER
    const sequenceDelta = (left.sequence ?? missing) - (right.sequence ?? missing)
    if (sequenceDelta !== 0) {
      return sequenceDelta
    }
    return (left.segmentId ?? '').localeCompare(right.segmentId ?? '')
  }

  private formatSegmentId = (segmentId: string | undefined): string | undefined => {
    if (segmentId == null || segmentId === '' || segmentId === 'undefined') {
      return undefined
    }
    return segmentId
  }

  private formatSimpleId = (simpleId: string | undefined): string | undefined => {
    if (simpleId == null || simpleId === '' || simpleId === 'undefined') {
      return undefined
    }
    return simpleId
  }
}
