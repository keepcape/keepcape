import { JsonConvert } from '@foxycape/core/kernal'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import type { Entry, FileEntry } from '@zip.js/zip.js'
import { loadZip } from '@/zip/loadZip'
import type { HttpClientOptions, IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { asApiResult } from '@/api'
import { isRecord } from '@/lib/is'
import type { IAccount } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import { ResponseCode } from '@/api/ApiConstants'
import type { IKVStorage } from '@/storage/IKVStorage'
import { TableNames } from '@/storage/TableNames'
import type { Resource } from '@/resource'
import type { ICloudSyncSettings } from './ICloudSyncSettings'
import type { DeletedDataStorage } from './DeletedDataStorage'
import type { ISynchronizedDataConvert } from './SynchronizedDataConvert'
import { resourceSyncKey } from './resourceSyncKey'
import { patchResourceSettings } from '@/storage/resourceSettings'
import type { BookSyncResolver } from './BookSyncResolver'
import type { ISyncTable, SyncTableRegistry } from './SyncTableRegistry'

export type SynchronizedData = {
  contentType?: string
  objectName?: string
  ownerId?: number | string
  tableName?: string
  resourceId?: string | number
  key?: string
  value?: string
  valueIsUrl?: number
  updateTime?: Date | string
  isDeleted?: number
  allowSync?: boolean
}

export type SynchronizeTransferData = {
  dataZipUrl?: string
  lockTime?: Date | string
  serverTime?: Date | string
  more?: boolean
  ownerId?: number
  datas?: SynchronizedData[]
}

export type UrlSignTransfer = {
  tableName?: string
  key?: string
  contentType?: string
  objectName?: string
  url?: string
}

type SynchronizedDataWrapper = {
  data: SynchronizedData
  localValue: Record<string, unknown> | null
  convertData: unknown
}

export type SynchronizedExecuterDeps = {
  apiClient: IApiClient
  httpClient: IHttpClient
  kv: IKVStorage
  account: IAccount
  registry: SyncTableRegistry
  deletedDataStorage: DeletedDataStorage
  convert: ISynchronizedDataConvert
  settings: ICloudSyncSettings
  bookResolver: BookSyncResolver
}

type PushTableDataOptions = {
  skipPendingCloudFile?: boolean
  /** Resource keys that failed to convert during this sync run. */
  skippedResourceKeys?: Set<string>
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export const checkRequireSync = (value: unknown, ownerId?: string) =>
  isPlainObject(value) &&
  !value.serverTime &&
  (isNullOrWhiteSpace(String(value.ownerId ?? '')) || String(value.ownerId) === String(ownerId ?? ''))

const lacksOfficialCloudFile = (value: unknown, ownerId?: string) => {
  if (!isPlainObject(value)) {
    return false
  }
  const owned =
    isNullOrWhiteSpace(String(value.ownerId ?? '')) || String(value.ownerId) === String(ownerId ?? '')
  if (!owned) {
    return false
  }
  const remoteResourceId = typeof value.remoteResourceId === 'string' ? value.remoteResourceId.trim() : ''
  const customFileId = typeof value.customFileId === 'string' ? value.customFileId.trim() : ''
  return !remoteResourceId && !customFileId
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

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A frozen socket must not leave sync in `syncing` until the next local edit. */
export const syncRequestTimeoutMs = 60_000

const withSyncTimeout = (options?: HttpClientOptions): HttpClientOptions => ({
  ...options,
  timeout: syncRequestTimeoutMs,
})

const fetchWithTimeout = (url: string, init: RequestInit) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), syncRequestTimeoutMs)
  return fetch(url, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer))
}

const isZipFile = (entry: Entry): entry is FileEntry => !entry.directory

const findZipEntry = (entries: Entry[], objectName: string): FileEntry | undefined => {
  const files = entries.filter(isZipFile)
  const normalized = objectName.replace(/\\/g, '/')
  const direct = files.find((entry) => entry.filename === objectName || entry.filename === normalized)
  if (direct) {
    return direct
  }
  const fileName = normalized.slice(normalized.lastIndexOf('/') + 1)
  if (!fileName) {
    return undefined
  }
  const pattern = new RegExp(`${escapeRegExp(fileName)}$`)
  return files.find((entry) => pattern.test(entry.filename))
}

/**
 * Official pull/push protocol against /reader/synchronizer/*.
 */
export class SynchronizedExecuter {
  constructor(private readonly deps: SynchronizedExecuterDeps) {}

  executePullData = async () => {
    await this.pullData(this.deps.settings.maxDataUpdateTime)
  }

  executePushData = async (tableNames: string[], options?: PushTableDataOptions) =>
    this.pushAllTableData(tableNames, options)

  private pullData = async (startTime?: Date | string, lockTime?: Date | string) => {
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
    await this.prepareTableDatas(transferData)
    await this.updateLocalData(transferData.datas ?? [])
    const serverTime = transferData.serverTime
    const hasAdvanced = isLaterTime(serverTime, startTime)
    if (hasAdvanced && serverTime) {
      await this.deps.settings.setMaxDataUpdateTime(serverTime)
    }
    if (transferData.more && hasAdvanced) {
      await this.pullData(serverTime, transferData.lockTime)
    }
    await this.deps.settings.setLastCloudSynchronizationDate(new Date())
  }

  private updateLocalData = async (datas: SynchronizedData[]) => {
    const user = await this.deps.account.getUser()
    const ownerId = user?.id ?? ''
    const tombstonesByTable = new Map<string, Set<string>>()
    const hasPendingDelete = async (tableName: string, key: string) => {
      const cacheKey = tableName.toLowerCase()
      let keys = tombstonesByTable.get(cacheKey)
      if (!keys) {
        keys = new Set(await this.deps.deletedDataStorage.listKeys(tableName))
        tombstonesByTable.set(cacheKey, keys)
      }
      return keys.has(key)
    }
    for (const data of datas) {
      const tableName = data.tableName ?? ''
      const table = this.deps.registry.get(tableName)
      if (!table || !data.key) {
        continue
      }
      const key = String(data.key)
      try {
        if (data.isDeleted) {
          await table.delete(ownerId, key, 'server')
          continue
        }
        if (await hasPendingDelete(tableName, key)) {
          continue
        }
        if (
          data.allowSync === false &&
          tableName.toLowerCase() === TableNames.ResourceTableName
        ) {
          await this.applyRemoteOptOut(ownerId, String(data.key), table)
          continue
        }
        if (!data.value) {
          continue
        }
        const parsed = JsonConvert.parse(data.value)
        const localData = await this.deps.convert.serverToLocalData(tableName, String(data.key), parsed)
        if (!localData || !isPlainObject(localData.value)) {
          continue
        }
        localData.value.serverTime = data.updateTime
        localData.value.ownerId = ownerId || localData.value.ownerId
        if (tableName.toLowerCase() === TableNames.ResourceTableName) {
          localData.value.fileSynced = true
        }
        await table.set(ownerId, localData.key, localData.value, 'server')
      } catch {
        continue
      }
    }
  }

  private applyRemoteOptOut = async (ownerId: string, key: string, table: ISyncTable) => {
    const existing = await table.get(ownerId, key)
    const resource = isPlainObject(existing) ? (existing as Resource) : undefined
    if (resource) {
      await table.set(
        ownerId,
        key,
        { ...resource, remoteResourceId: undefined, fileSynced: false },
        'server',
      )
    }
    await patchResourceSettings(
      this.deps.kv,
      { simpleId: resource?.simpleId },
      'sync',
      { allowSync: false },
      'server',
    )
  }

  private prepareTableDatas = async (transferData: SynchronizeTransferData) => {
    if (!transferData.datas?.length) {
      return
    }
    if (transferData.dataZipUrl) {
      const zipData = await this.deps.httpClient.get(transferData.dataZipUrl, {
        responseType: 'blob',
        timeout: syncRequestTimeoutMs,
      })
      if (isNullOrWhiteSpace(zipData)) {
        return
      }
      const { ZipReader, BlobReader, TextWriter } = await loadZip()
      const reader = new ZipReader(new BlobReader(zipData))
      try {
        const entries = await reader.getEntries()
        for (const data of transferData.datas) {
          if (data.isDeleted === 1 || data.allowSync === false || !data.objectName) {
            continue
          }
          const file = findZipEntry(entries, data.objectName)
          if (!file) {
            continue
          }
          const value = await file.getData(new TextWriter())
          data.value = value.replace(/\r\n/g, '\\r\\n').replace(/\n/g, '\\n').replace(/\r/g, '\\r')
        }
      } finally {
        await reader.close()
      }
      return
    }
    const downloadBody = transferData.datas
      .filter((item) => item.isDeleted !== 1 && item.allowSync !== false && item.valueIsUrl === 1)
      .map((item) => ({ tableName: item.tableName, key: item.key }))
    const signedUrls: UrlSignTransfer[] = []
    if (downloadBody.length > 0) {
      const result = asApiResult<UrlSignTransfer[]>(
        await this.deps.apiClient.post(
          '/reader/synchronizer/getdownloadurls',
          downloadBody,
          true,
          undefined,
          withSyncTimeout({ requestBodyType: 'raw' }),
        ),
      )
      if (!result?.success) {
        throw new Error('getdownloadurls failed.')
      }
      signedUrls.push(...(result.data ?? []))
    }
    for (const data of transferData.datas) {
      if (data.valueIsUrl !== 1 || data.isDeleted === 1 || data.allowSync === false) {
        continue
      }
      const downloadUrl = signedUrls.find(
        (item) => item.tableName === data.tableName && item.key === data.key,
      )?.url
      if (!downloadUrl) {
        continue
      }
      const value = await this.deps.httpClient.get(downloadUrl, {
        responseType: 'text',
        timeout: syncRequestTimeoutMs,
      })
      if (isNullOrWhiteSpace(value)) {
        continue
      }
      data.value =
        typeof value === 'string'
          ? value.replace(/\r\n/g, '\\r\\n').replace(/\n/g, '\\n').replace(/\r/g, '\\r')
          : JsonConvert.stringify(value)
    }
  }

  private pushAllTableData = async (tableNames: string[], options?: PushTableDataOptions) => {
    const skipPendingCloudFile = options?.skipPendingCloudFile === true
    const skippedResourceKeys = options?.skippedResourceKeys
    const ownerId = await this.deps.account.getOwnerId()
    const wrappers: SynchronizedDataWrapper[] = []
    const batchSize = 1000
    let pushSuccess = false
    for (const tableName of tableNames) {
      const table = this.deps.registry.get(tableName)
      if (!table) {
        continue
      }
      const keyValues = await table.list(ownerId)
      for (const [key, value] of keyValues.entries()) {
        const isResource = tableName === TableNames.ResourceTableName
        const resourceKey = String(key)
        if (isResource && skippedResourceKeys?.has(resourceKey)) {
          continue
        }
        const pendingCloudFile =
          !skipPendingCloudFile && isResource && lacksOfficialCloudFile(value, ownerId)
        if (!pendingCloudFile && !checkRequireSync(value, ownerId)) {
          continue
        }
        let converted: unknown
        try {
          converted = await this.deps.convert.localToServerData(tableName, key, value)
        } catch (error) {
          if (!isResource) {
            throw error
          }
          skippedResourceKeys?.add(resourceKey)
          console.log('skip resource sync', resourceKey, error)
          continue
        }
        if (!converted) {
          continue
        }
        const synchronizedData: SynchronizedData = {
          tableName,
          key: String(key),
          isDeleted: 0,
          valueIsUrl: 1,
        }
        if (isResource && isPlainObject(value)) {
          synchronizedData.allowSync = this.deps.bookResolver.isIncluded(
            value as Resource,
            this.deps.settings.bookSyncScope,
          )
        }
        await this.deps.kv.set(
          TableNames.SyncingDatasTableName,
          `${tableName}-${synchronizedData.key}`,
          '1',
          'server',
        )
        if (tableName === TableNames.ResourceTableName) {
          if (wrappers.length > 0) {
            pushSuccess = await this.pushBatchData(wrappers, wrappers.length > 5, ownerId)
            wrappers.length = 0
          }
          const syncedResource = isPlainObject(converted) ? (converted as Resource) : undefined
          synchronizedData.resourceId = resourceSyncKey(syncedResource ?? (value as Resource))
          const localValue = value as Record<string, unknown>
          if (syncedResource) {
            const remoteResourceId = syncedResource.remoteResourceId
            if (typeof remoteResourceId === 'string' && remoteResourceId.trim()) {
              localValue.remoteResourceId = remoteResourceId.trim()
            }
          }
          pushSuccess = await this.pushBatchData(
            [{ data: synchronizedData, localValue, convertData: converted }],
            false,
            ownerId,
          )
          if (pushSuccess) {
            return { success: true, continue: true }
          }
          continue
        }
        wrappers.push({
          data: synchronizedData,
          localValue: value as Record<string, unknown>,
          convertData: converted,
        })
        if (wrappers.length >= batchSize) {
          pushSuccess = await this.pushBatchData(wrappers, true, ownerId)
          wrappers.length = 0
          if (pushSuccess) {
            return { success: true, continue: true }
          }
        }
      }
      const deletedKeys = await this.deps.deletedDataStorage.listKeys(tableName)
      wrappers.push(
        ...deletedKeys.map((key) => ({
          data: { tableName, key: String(key), isDeleted: 1 },
          localValue: null,
          convertData: null,
        })),
      )
      if (wrappers.length >= batchSize) {
        pushSuccess = await this.pushBatchData(wrappers, true, ownerId)
        wrappers.length = 0
        if (pushSuccess) {
          return { success: true, continue: true }
        }
      }
    }
    if (wrappers.length > 0) {
      pushSuccess = await this.pushBatchData(wrappers, wrappers.length > 5, ownerId)
    }
    return { success: pushSuccess, continue: false }
  }

  private pushBatchData = async (
    wrappers: SynchronizedDataWrapper[],
    isBatch: boolean,
    ownerId: string,
  ) => {
    await this.uploadFiles(wrappers, isBatch)
    if (wrappers.length === 0) {
      return false
    }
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
    const deletedKeysByTable = new Map<string, string[]>()
    for (const item of wrappers) {
      if (item.data.isDeleted === 1) {
        const tableName = item.data.tableName ?? ''
        const deletedKeys = deletedKeysByTable.get(tableName) ?? []
        deletedKeys.push(String(item.data.key))
        deletedKeysByTable.set(tableName, deletedKeys)
        await this.deps.kv.delete(
          TableNames.SyncingDatasTableName,
          `${tableName}-${item.data.key}`,
          'server',
        )
        continue
      }
      const isSyncing = await this.deps.kv.get(
        TableNames.SyncingDatasTableName,
        `${item.data.tableName}-${item.data.key}`,
      )
      if (isSyncing && item.localValue) {
        item.localValue.serverTime = serverTime
        item.localValue.ownerId = ownerId || item.localValue.ownerId
        if (item.data.tableName === TableNames.ResourceTableName) {
          delete item.localValue.revokedRemoteResourceId
          item.localValue.fileSynced = true
        }
        const table = this.deps.registry.get(item.data.tableName ?? '')
        await table?.set(ownerId, String(item.data.key), item.localValue, 'server')
        await this.deps.kv.delete(
          TableNames.SyncingDatasTableName,
          `${item.data.tableName}-${item.data.key}`,
          'server',
        )
      }
    }
    for (const [tableName, keys] of deletedKeysByTable) {
      await this.deps.deletedDataStorage.deleteItems(tableName, keys)
    }
    const deletedOfficialResource = wrappers.some(
      (item) =>
        item.data.isDeleted === 1 &&
        (item.data.tableName ?? '').toLowerCase() === TableNames.ResourceTableName,
    )
    if (deletedOfficialResource) {
      await this.deps.account.refreshUser(true)
    }
    return true
  }

  private uploadFiles = async (wrappers: SynchronizedDataWrapper[], isBatch: boolean) => {
    const uploadDatas = wrappers.filter((item) => item.data.isDeleted !== 1)
    if (uploadDatas.length === 0) {
      return
    }
    const body = uploadDatas.map((item) => {
      const data = { ...item.data, contentType: 'application/json' }
      if (data.resourceId != null) {
        data.key = String(data.resourceId)
      }
      return data
    })
    const response = asApiResult<UrlSignTransfer[]>(
      await this.deps.apiClient.post(
        '/reader/synchronizer/getputurls',
        body,
        true,
        undefined,
        withSyncTimeout({ requestBodyType: 'raw' }),
      ),
    )
    if (!response?.success) {
      throw new Error(response?.description ?? 'getputurls failed')
    }
    const urls = response.data ?? []
    if (isBatch) {
      await this.uploadDataAsZip(urls, uploadDatas)
      return
    }
    for (const item of urls) {
      if (!item.url) {
        continue
      }
      const data = uploadDatas.find(
        (entry) =>
          entry.data.tableName === item.tableName &&
          (entry.data.key === item.key || String(entry.data.resourceId) === item.key),
      )
      if (data?.convertData) {
        await this.uploadDataAsJson(item.url, data.convertData)
      }
    }
  }

  private uploadDataAsJson = async (url: string, data: unknown) => {
    const response = await fetchWithTimeout(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JsonConvert.stringify(data),
    })
    if (!response.ok) {
      throw new Error(response.statusText)
    }
  }

  private uploadDataAsZip = async (urls: UrlSignTransfer[], datas: SynchronizedDataWrapper[]) => {
    const { ZipWriter, BlobWriter, TextReader } = await loadZip()
    const blobWriter = new BlobWriter('application/zip')
    const writer = new ZipWriter(blobWriter)
    try {
      for (const item of datas) {
        const objectName = urls.find(
          (entry) => entry.tableName === item.data.tableName && entry.key === item.data.key,
        )?.objectName
        if (!objectName) {
          throw new Error('missing objectName')
        }
        await writer.add(objectName, new TextReader(JsonConvert.stringify(item.convertData)), {
          level: 9,
        })
      }
      await writer.close()
    } catch (error) {
      try {
        await writer.close()
      } catch {
        // Already closed or failed while writing.
      }
      throw error
    }
    const file = await blobWriter.getData()
    const result = asApiResult<string>(
      await this.deps.apiClient.get(
        '/reader/synchronizer/getbatchputurl',
        { contentType: 'application/zip' },
        true,
        withSyncTimeout(),
      ),
    )
    const putUrl = isRecord(result?.data) ? undefined : result?.data
    const url = typeof putUrl === 'string' ? putUrl : typeof result?.data === 'string' ? result.data : ''
    if (!url) {
      throw new Error('missing batch put url')
    }
    const response = await fetchWithTimeout(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/zip' },
      body: file,
    })
    if (!response.ok) {
      throw new Error(response.statusText)
    }
  }
}
