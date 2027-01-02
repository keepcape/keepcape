import { JsonConvert } from '@foxycape/core/kernal'
import type { HttpClientOptions } from '@foxycape/core/kernal/network/IHttpClient'
import { asApiResult } from '@/api'
import { ResponseCode } from '@/api/ApiConstants'
import type { IAccount } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import type { BookSyncResolver } from '@/cloud/BookSyncResolver'
import type { ICloudSyncSettings } from '@/cloud/ICloudSyncSettings'
import type { ISynchronizedDataConvert } from '@/cloud/SynchronizedDataConvert'
import { resourceSyncKey } from '@/cloud/resourceSyncKey'
import type { Resource } from '@/resource'
import { TableNames } from '@/storage/TableNames'
import type { ISyncChangeProcessor } from './ISyncChangeProcessor'
import { readStorageText, writeStorageText } from './fileStorageBytes'
import { itemPath } from './syncPaths'
import type { IFileStorage } from './sync-source'
import type { SyncRecord } from './sync-source/types'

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
  account: IAccount
  convert: ISynchronizedDataConvert
  bookResolver: BookSyncResolver
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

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

const withSyncTimeout = (options?: HttpClientOptions): HttpClientOptions => ({
  ...options,
  timeout: syncRequestTimeoutMs,
})

const stampPayload = (record: SyncRecord, serverTime: Date | string | undefined) => {
  if (!serverTime || record.deleted) {
    return
  }
  if (!isPlainObject(record.payload)) {
    record.payload = { serverTime }
    return
  }
  record.payload = { ...record.payload, serverTime }
}

/** Official metadata plus the selected {@link IFileStorage} for record bodies. */
export class SyncChangeProcessor implements ISyncChangeProcessor {
  constructor(private readonly deps: SyncChangeProcessorDeps) {}

  pull = async (): Promise<SyncRecord[]> => {
    const records: SyncRecord[] = []
    await this.pullData(records, this.deps.settings.maxDataUpdateTime)
    return records
  }

  push = async (records: SyncRecord[]) => {
    const skippedResourceKeys = new Set<string>()
    await this.pushBatch(records, skippedResourceKeys)
  }

  private pullData = async (
    records: SyncRecord[],
    startTime?: Date | string,
    lockTime?: Date | string,
  ) => {
    const startIso = toIso(startTime)
    const query: Record<string, string> = {
      lockTime: toIso(lockTime),
      pullVersion: '2.0',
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
    const transferData = result.data
    records.push(...(await this.toRecords(transferData.datas ?? [])))
    const serverTime = transferData.serverTime
    const hasAdvanced = isLaterTime(serverTime, startTime)
    if (hasAdvanced && serverTime) {
      await this.deps.settings.setMaxDataUpdateTime(serverTime)
    }
    if (transferData.more && hasAdvanced) {
      await this.pullData(records, serverTime, transferData.lockTime)
    }
    await this.deps.settings.setLastCloudSynchronizationDate(new Date())
  }

  private toRecords = async (datas: SyncMetadata[]): Promise<SyncRecord[]> => {
    const records: SyncRecord[] = []
    for (const data of datas) {
      const tableName = data.tableName?.trim() ?? ''
      const key = data.key == null ? '' : String(data.key)
      if (!tableName || !key) {
        continue
      }
      const updatedAt = asUpdatedAt(data.updateTime)
      if (data.isDeleted) {
        records.push({ tableName, key, updatedAt, deleted: true })
        continue
      }
      if (
        data.allowSync === false &&
        tableName.toLowerCase() === TableNames.ResourceTableName
      ) {
        records.push({
          tableName,
          key,
          updatedAt,
          deleted: false,
          payload: { allowSync: false },
        })
        continue
      }
      try {
        const text = await readStorageText(this.deps.files, itemPath(tableName, key))
        if (!text) {
          continue
        }
        const parsed = JsonConvert.parse(text)
        const localData = await this.deps.convert.serverToLocalData(tableName, key, parsed)
        if (!localData) {
          continue
        }
        records.push({
          tableName,
          key: localData.key,
          updatedAt,
          deleted: false,
          payload: localData.value,
        })
      } catch {
        continue
      }
    }
    return records
  }

  private pushBatch = async (records: SyncRecord[], skippedResourceKeys: Set<string>) => {
    const wrappers: PushWrapper[] = []
    const batchSize = 1000
    for (const record of records) {
      if (record.deleted) {
        wrappers.push({
          record,
          data: { tableName: record.tableName, key: record.key, isDeleted: 1 },
          convertData: null,
        })
        if (wrappers.length >= batchSize) {
          await this.flushWrappers(wrappers)
          wrappers.length = 0
        }
        continue
      }
      const isResource = record.tableName.toLowerCase() === TableNames.ResourceTableName
      if (isResource && skippedResourceKeys.has(record.key)) {
        continue
      }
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
        skippedResourceKeys.add(record.key)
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
        data.allowSync = this.deps.bookResolver.isIncluded(
          record.payload as Resource,
          this.deps.settings.bookSyncScope,
        )
        const syncedResource = isPlainObject(converted) ? (converted as Resource) : undefined
        data.resourceId = resourceSyncKey(syncedResource ?? (record.payload as Resource))
        if (wrappers.length > 0) {
          await this.flushWrappers(wrappers)
          wrappers.length = 0
        }
        await this.flushWrappers([{ record, data, convertData: converted }])
        continue
      }
      wrappers.push({ record, data, convertData: converted })
      if (wrappers.length >= batchSize) {
        await this.flushWrappers(wrappers)
        wrappers.length = 0
      }
    }
    if (wrappers.length > 0) {
      await this.flushWrappers(wrappers)
    }
  }

  private flushWrappers = async (wrappers: PushWrapper[]) => {
    if (wrappers.length === 0) {
      return
    }
    await this.writeBodies(wrappers)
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
    const serverTime = result.data?.serverTime
    const deletedResource = wrappers.some(
      (item) =>
        item.record.deleted &&
        item.record.tableName.toLowerCase() === TableNames.ResourceTableName,
    )
    for (const item of wrappers) {
      stampPayload(item.record, serverTime)
      if (
        !item.record.deleted &&
        item.record.tableName.toLowerCase() === TableNames.ResourceTableName &&
        isPlainObject(item.convertData) &&
        isPlainObject(item.record.payload)
      ) {
        item.record.payload.fileSynced = true
        delete item.record.payload.revokedRemoteResourceId
      }
    }
    if (deletedResource) {
      await this.deps.account.refreshUser(true)
    }
  }

  private writeBodies = async (wrappers: PushWrapper[]) => {
    for (const item of wrappers) {
      const tableName = item.record.tableName
      const key = item.record.key
      const path = itemPath(tableName, key)
      if (item.record.deleted) {
        if (tableName.toLowerCase() === TableNames.ResourceTableName) {
          await this.deleteResourceFiles(path)
        }
        await this.deps.files.deleteFile(path)
        continue
      }
      await writeStorageText(this.deps.files, path, JsonConvert.stringify(item.convertData))
    }
  }

  private deleteResourceFiles = async (path: string) => {
    const text = await readStorageText(this.deps.files, path)
    if (!text) {
      return
    }
    try {
      const parsed = JsonConvert.parse(text)
      if (!isPlainObject(parsed)) {
        return
      }
      if (typeof parsed.filePath === 'string' && parsed.filePath.trim()) {
        await this.deps.files.deleteFile(parsed.filePath.trim())
      }
      if (typeof parsed.coverPath === 'string' && parsed.coverPath.trim()) {
        await this.deps.files.deleteFile(parsed.coverPath.trim())
      }
    } catch {
      // Keep deleting the record JSON even if the stored paths cannot be read.
    }
  }
}
