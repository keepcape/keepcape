import { JsonConvert } from '@foxycape/core/kernal'
import type { HttpClientOptions } from '@foxycape/core/kernal/network/IHttpClient'
import { asApiResult } from '@/api'
import { ResponseCode } from '@/api/ApiConstants'
import type { IApiClient } from '@/api/IApiClient'
import type { BookSyncResolver } from '@/cloud/BookSyncResolver'
import type { ICloudSyncSettings } from '@/cloud/ICloudSyncSettings'
import type { ISynchronizedDataConvert } from '@/cloud/SynchronizedDataConvert'
import { resourceSyncKey } from '@/cloud/resourceSyncKey'
import type { Resource } from '@/resource'
import { TableNames } from '@/storage/TableNames'
import type { ISyncChangeProcessor } from './ISyncChangeProcessor'
import { mapConcurrently, readStorageJson, writeStorageText } from './fileStorageBytes'
import { asCoverPath, asFilePath, itemPath } from './syncPaths'
import type { IFileStorage } from './sync-source'
import type { SyncRecord } from './sync-source/types'
import { isPlainObject } from './tables/syncTableHelpers'

type SyncMetadata = {
  tableName?: string
  resourceId?: string | number
  key?: string
  updateTime?: Date | string
  isDeleted?: number
  allowSync?: boolean
}

type SynchronizeTransferData = {
  lockTime?: Date | string
  serverTime?: Date | string
  more?: boolean
  datas?: SyncMetadata[]
}

type PushWrapper = {
  record: SyncRecord
  data: SyncMetadata
  convertData: unknown
}

export type SyncChangeProcessorDeps = {
  apiClient: IApiClient
  files: IFileStorage
  settings: ICloudSyncSettings
  convert: ISynchronizedDataConvert
  bookResolver: BookSyncResolver
}

const toIso = (value?: Date | string) => {
  if (value == null || value === '') {
    return ''
  }
  const text = value instanceof Date ? value.toISOString() : String(value).trim()
  if (!text || text === 'undefined' || text === 'null') {
    return ''
  }
  if (Number.isNaN(new Date(text).getTime())) {
    return ''
  }
  return text
}

const isLaterTime = (next?: Date | string, current?: Date | string) => {
  if (!next) {
    return false
  }
  if (!current) {
    return true
  }
  const nextMs = new Date(next).getTime()
  const currentMs = new Date(current).getTime()
  if (Number.isNaN(nextMs) || Number.isNaN(currentMs)) {
    return String(next) !== String(current)
  }
  return nextMs > currentMs
}

const asUpdatedAt = (value?: Date | string) => {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? Date.now() : value.getTime()
  }
  if (typeof value === 'string' && value.trim()) {
    const time = new Date(value).getTime()
    return Number.isNaN(time) ? Date.now() : time
  }
  return Date.now()
}

export const syncRequestTimeoutMs = 60_000

/** Small enough that a failed round keeps the records already pushed. */
const pushBatchSize = 200

const withSyncTimeout = (options?: HttpClientOptions): HttpClientOptions => ({
  ...options,
  timeout: syncRequestTimeoutMs,
})

const isResourceTable = (tableName: string) =>
  tableName.toLowerCase() === TableNames.ResourceTableName

/** Undefined when the key cannot be stored as one path segment. */
const recordPath = (tableName: string, key: string) => {
  try {
    return itemPath(tableName, key)
  } catch {
    return undefined
  }
}

/** Marks a pushed record. Deleted records are stamped too, so the caller can drop their tombstones. */
const stampPayload = ({ record, data, convertData }: PushWrapper, serverTime: Date | string) => {
  const payload: Record<string, unknown> = {
    ...(isPlainObject(record.payload) ? record.payload : {}),
    serverTime,
  }
  if (!record.deleted && isResourceTable(record.tableName)) {
    const stored = data.allowSync && isPlainObject(convertData) ? convertData : {}
    payload.filePath = asFilePath(stored.filePath)
    payload.coverPath = asCoverPath(stored.coverPath)
    payload.fileSynced = data.allowSync === true
  }
  record.payload = payload
}

/**
 * Official metadata plus the selected {@link IFileStorage} for record bodies.
 * Only records that reached the server get `payload.serverTime`.
 */
export class SyncChangeProcessor implements ISyncChangeProcessor {
  constructor(private readonly deps: SyncChangeProcessorDeps) {}

  pull = async (): Promise<SyncRecord[]> => {
    const records: SyncRecord[] = []
    const initialTime = this.deps.settings.maxDataUpdateTime
    let startTime = initialTime
    let lockTime: Date | string | undefined
    for (;;) {
      const transferData = await this.pullPage(startTime, lockTime)
      records.push(...(await this.toRecords(transferData.datas ?? [])))
      const serverTime = transferData.serverTime
      if (!serverTime || !isLaterTime(serverTime, startTime)) {
        break
      }
      startTime = serverTime
      lockTime = transferData.lockTime
      if (!transferData.more) {
        break
      }
    }
    if (startTime && startTime !== initialTime) {
      await this.deps.settings.setMaxDataUpdateTime(startTime)
    }
    await this.deps.settings.setLastCloudSynchronizationDate(new Date())
    return records
  }

  push = async (records: SyncRecord[]) => {
    await this.pushBatch(this.freeSpaceFirst(records))
  }

  private pullPage = async (startTime?: Date | string, lockTime?: Date | string) => {
    const startIso = toIso(startTime)
    const query: Record<string, string> = {
      lockTime: toIso(lockTime),
      pullVersion: '3.0',
    }
    if (startIso) {
      query.startTime = startIso
    }
    const result = asApiResult<SynchronizeTransferData>(
      await this.deps.apiClient.get('/reader/synchronizer/pull', query, true, withSyncTimeout()),
    )
    if (result?.code === ResponseCode.DisabledCloudDataSync) {
      throw new Error('DisabledCloudDataSync')
    }
    if (!result?.success || !result.data) {
      throw new Error('pull failed')
    }
    return result.data
  }

  private toRecords = async (datas: SyncMetadata[]): Promise<SyncRecord[]> => {
    const records = await mapConcurrently(datas, this.toRecord)
    return records.filter((record): record is SyncRecord => record !== undefined)
  }

  private toRecord = async (data: SyncMetadata): Promise<SyncRecord | undefined> => {
    const tableName = data.tableName?.trim() ?? ''
    const key = data.key == null ? '' : String(data.key)
    if (!tableName || !key) {
      return undefined
    }
    const updatedAt = asUpdatedAt(data.updateTime)
    if (data.isDeleted) {
      return { tableName, key, updatedAt, deleted: true }
    }
    if (data.allowSync === false && isResourceTable(tableName)) {
      return { tableName, key, updatedAt, deleted: false, payload: { allowSync: false } }
    }
    const path = recordPath(tableName, key)
    const parsed = path ? await readStorageJson(this.deps.files, path) : undefined
    if (parsed === undefined) {
      return undefined
    }
    const localData = await this.deps.convert.serverToLocalData(tableName, key, parsed)
    if (!localData) {
      return undefined
    }
    return { tableName, key: localData.key, updatedAt, deleted: false, payload: localData.value }
  }

  private isIncluded = (resource: Resource) =>
    this.deps.bookResolver.isIncluded(resource, this.deps.settings.bookSyncScope)

  /** Deletes and opt-outs go first, so a full account can still free space. */
  private freeSpaceFirst = (records: SyncRecord[]) => {
    const idOf = (record: SyncRecord) => `${record.tableName}\n${record.key}`
    const liveIds = new Set(records.filter((record) => !record.deleted).map(idOf))
    const freesSpace = (record: SyncRecord) => {
      if (record.deleted) {
        return !liveIds.has(idOf(record))
      }
      return (
        isResourceTable(record.tableName) &&
        isPlainObject(record.payload) &&
        !this.isIncluded(record.payload as Resource)
      )
    }
    return [...records.filter(freesSpace), ...records.filter((record) => !freesSpace(record))]
  }

  private pushBatch = async (records: SyncRecord[]) => {
    const wrappers: PushWrapper[] = []
    const flush = async () => {
      await this.flushWrappers(wrappers)
      wrappers.length = 0
    }
    for (const record of records) {
      if (!recordPath(record.tableName, record.key)) {
        continue
      }
      if (record.deleted) {
        if (wrappers.some((item) => item.record.tableName === record.tableName && item.record.key === record.key)) {
          await flush()
        }
        wrappers.push({
          record,
          data: { tableName: record.tableName, key: record.key, isDeleted: 1 },
          convertData: null,
        })
        if (wrappers.length >= pushBatchSize) {
          await flush()
        }
        continue
      }
      const isResource = isResourceTable(record.tableName)
      let converted: unknown
      try {
        converted = await this.deps.convert.localToServerData(
          record.tableName,
          record.key,
          record.payload,
        )
      } catch (error) {
        if (!isResource) {
          throw error
        }
        console.log('skip resource sync', record.key, error)
        continue
      }
      if (!converted) {
        continue
      }
      const data: SyncMetadata = {
        tableName: record.tableName,
        key: record.key,
        isDeleted: 0,
      }
      if (isResource && isPlainObject(record.payload)) {
        data.allowSync = this.isIncluded(record.payload as Resource)
        const syncedResource = isPlainObject(converted) ? (converted as Resource) : undefined
        data.resourceId = resourceSyncKey(syncedResource ?? (record.payload as Resource))
        if (data.allowSync) {
          await flush()
          await this.flushWrappers([{ record, data, convertData: converted }])
          continue
        }
      }
      wrappers.push({ record, data, convertData: converted })
      if (wrappers.length >= pushBatchSize) {
        await flush()
      }
    }
    await flush()
  }

  private flushWrappers = async (wrappers: PushWrapper[]) => {
    if (wrappers.length === 0) {
      return
    }
    await mapConcurrently(wrappers, this.writeBody)
    const datas = wrappers.map((item) => {
      const data = { ...item.data }
      if (data.resourceId != null) {
        data.key = String(data.resourceId)
      }
      return data
    })
    const result = asApiResult<{ serverTime?: Date | string }>(
      await this.deps.apiClient.post(
        '/reader/synchronizer/push',
        { datas },
        true,
        undefined,
        withSyncTimeout({ requestBodyType: 'raw' }),
      ),
    )
    if (result?.code === ResponseCode.DisabledCloudDataSync) {
      throw new Error('DisabledCloudDataSync')
    }
    if (!result?.success) {
      throw new Error(result?.description ?? 'push failed')
    }
    const serverTime = result.data?.serverTime || new Date().toISOString()
    for (const item of wrappers) {
      stampPayload(item, serverTime)
    }
  }

  private writeBody = async ({ record, data, convertData }: PushWrapper) => {
    const path = itemPath(record.tableName, record.key)
    const isOptOut = data.allowSync === false
    if (!record.deleted && !isOptOut) {
      await writeStorageText(this.deps.files, path, JsonConvert.stringify(convertData))
      return
    }
    if (isResourceTable(record.tableName)) {
      await this.deleteResourceFiles(path, convertData)
    }
    await this.deps.files.deleteFile(path)
  }

  /** Runs before the record JSON is removed, so a retry still finds the paths. */
  private deleteResourceFiles = async (path: string, local: unknown) => {
    const stored = await readStorageJson(this.deps.files, path)
    const remote = isPlainObject(stored) ? stored : {}
    const paths = new Set([
      asFilePath(remote.filePath),
      asCoverPath(remote.coverPath),
      isPlainObject(local) ? asFilePath(local.filePath) : undefined,
    ])
    for (const target of paths) {
      if (target) {
        await this.deps.files.deleteFile(target)
      }
    }
  }
}
