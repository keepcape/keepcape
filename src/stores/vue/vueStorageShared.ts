import {
  EventNames,
  type IEventEmitter,
} from '@foxycape/core/kernal'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { StorageOrigin } from '@/storage/IStorage'
import type { SyncMeta } from '@/storage/SyncMeta'
import type { IOwner } from '@/identity/IOwner'
import { toRaw, unref } from 'vue'
import { TableNames } from '@/storage/TableNames'
import type { TableDataChangeAction, TableDataChangePayload } from '@/storage/tableChange'
import { syncedServerTime } from '@/storage/tableChange'

export type { StorageOrigin }
export type { TableDataChangeAction, TableDataChangePayload }
export { syncedServerTime }

export interface VueStorageOptions {
  events?: IEventEmitter
  owner?: IOwner
}

const isPlainObject = (value: object) => {
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

const isBinary = (value: object) =>
  value instanceof ArrayBuffer ||
  value instanceof Blob ||
  ArrayBuffer.isView(value)

/**
 * Strip Vue proxies so IndexedDB can structured-clone the value.
 * Keeps ArrayBuffer / Date / Map / Set intact; only rebuilds plain objects and arrays.
 */
export const toStorageValue = <T>(value: T, seen = new WeakMap<object, unknown>()): T => {
  const unwrapped = unref(value) as T
  if (unwrapped === null || unwrapped === undefined || typeof unwrapped !== 'object') {
    return unwrapped
  }
  const raw = toRaw(unwrapped) as T & object
  if (seen.has(raw)) {
    return seen.get(raw) as T
  }
  if (
    raw instanceof Date ||
    raw instanceof Map ||
    raw instanceof Set ||
    isBinary(raw)
  ) {
    return raw
  }
  if (Array.isArray(raw)) {
    const clone: unknown[] = []
    seen.set(raw, clone)
    for (const item of raw) {
      clone.push(toStorageValue(item, seen))
    }
    return clone as T
  }
  if (!isPlainObject(raw)) {
    return raw
  }
  const clone: Record<string, unknown> = {}
  seen.set(raw, clone)
  for (const key of Object.keys(raw)) {
    clone[key] = toStorageValue((raw as Record<string, unknown>)[key], seen)
  }
  return clone as T
}

export const isSyncableRecord = (value: unknown): value is Record<string, unknown> & SyncMeta =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && isPlainObject(value)

export const deleteChangePayload = (
  key: string,
  row?: unknown,
  resource?: unknown,
): TableDataChangePayload => {
  const serverTime = syncedServerTime(row)
  const payload: TableDataChangePayload = { key }
  if (resource !== undefined) {
    payload.resource = resource
  }
  if (serverTime !== undefined) {
    payload.serverTime = serverTime
  }
  return payload
}

export const stampLocalSyncMeta = async <T extends SyncMeta>(
  payload: T,
  owner?: IOwner,
): Promise<T> => {
  payload.serverTime = null
  payload.ownerId = owner ? await owner.getOwnerId() : ''
  return payload
}

export const clearSyncingData = async (kv: IKVStorage, tableName: string, key: string) => {
  await kv.delete(TableNames.SyncingDatasTableName, `${tableName}-${key}`)
}

export const emitTableChange = (
  events: IEventEmitter | undefined,
  tableName: string,
  action: TableDataChangeAction,
  payload: TableDataChangePayload,
  from?: StorageOrigin,
) => {
  events?.emit(
    EventNames.TableDataChange,
    tableName.toLowerCase(),
    action,
    payload,
    from,
  )
}
