import type { Segment } from '@/ai/summary/types'
import type { IKVStorage } from '@/storage/IKVStorage'
import type {
  ISegmentSummaryStorage,
  SegmentSummaryStatusFilter,
  StoredSegmentSummary,
} from '@/storage/ISegmentSummaryStorage'
import type { StorageOrigin } from '@/storage/IStorage'
import { segmentSummarySyncKey } from '@/cloud/segmentSummarySyncKey'
import { TableNames } from '@/storage/TableNames'
import {
  clearSyncingData,
  deleteChangePayload,
  emitTableChange,
  stampLocalSyncMeta,
  toStorageValue,
  type VueStorageOptions,
} from './vueStorageShared'

/**
 * Vue-aware {@link ISegmentSummaryStorage} decorator.
 * Unwraps reactive proxies, stamps local sync metadata, and emits table change events.
 */
export class VueSegmentSummaryStorage implements ISegmentSummaryStorage {
  constructor(
    private readonly storage: ISegmentSummaryStorage,
    private readonly kv: IKVStorage,
    private readonly options: VueStorageOptions = {},
  ) {}

  get = (ownerId: string, simpleId: string, segmentId: string) =>
    this.storage.get(ownerId, simpleId, segmentId)

  put = async (ownerId: string, segment: Segment, from?: StorageOrigin) => {
    const payload = toStorageValue(segment)
    let resolvedOwnerId = ownerId
    const syncKey = segmentSummarySyncKey(segment.simpleId, segment.id)
    if (from !== 'server') {
      await stampLocalSyncMeta(payload, this.options.owner)
      resolvedOwnerId = payload.ownerId ?? ownerId
      if (syncKey) {
        await clearSyncingData(this.kv, TableNames.SegmentSummariesTableName, syncKey)
      }
    }
    await this.storage.put(resolvedOwnerId, payload, from)
    if (syncKey) {
      emitTableChange(
        this.options.events,
        TableNames.SegmentSummariesTableName,
        'set',
        { key: syncKey, content: payload },
        from,
      )
    }
  }

  listByOwner = (ownerId: string) => this.storage.listByOwner(ownerId)

  listByResource = (ownerId: string, simpleId: string) =>
    this.storage.listByResource(ownerId, simpleId)

  listByStatus = (
    ownerId: string,
    simpleId: string,
    status: SegmentSummaryStatusFilter,
  ): Promise<StoredSegmentSummary[]> => this.storage.listByStatus(ownerId, simpleId, status)

  delete = async (
    ownerId: string,
    simpleId: string,
    segmentId: string,
    from?: StorageOrigin,
  ) => {
    const existing = await this.storage.get(ownerId, simpleId, segmentId)
    await this.storage.delete(ownerId, simpleId, segmentId, from)
    const syncKey = segmentSummarySyncKey(simpleId, segmentId)
    if (!syncKey) {
      return
    }
    emitTableChange(
      this.options.events,
      TableNames.SegmentSummariesTableName,
      'delete',
      deleteChangePayload(syncKey, existing),
      from,
    )
  }

  deleteByResource = (ownerId: string, simpleId: string) =>
    this.storage.deleteByResource(ownerId, simpleId)
}
