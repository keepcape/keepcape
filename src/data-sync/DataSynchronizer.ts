import { EventNames, type IEventEmitter } from '@foxycape/core/kernal'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import type { IAccount } from '@/account'
import type { BookSyncResolver } from '@/cloud/BookSyncResolver'
import { CloudSyncEvents } from '@/cloud/CloudSyncEvents'
import type { ICloudSyncSettings } from '@/cloud/ICloudSyncSettings'
import type { DeletedDataStorage } from '@/cloud/DeletedDataStorage'
import type { Resource } from '@/resource'
import { needsResourceExtract } from '@/resource/coverStatus'
import { isExtractPending, onExtractSettled } from '@/resource/pendingExtract'
import type { IStorage, StorageOrigin } from '@/storage/IStorage'
import { patchResourceSettings } from '@/storage/resourceSettings'
import {
  syncedServerTime,
  type TableDataChangeAction,
  type TableDataChangePayload,
} from '@/storage/tableChange'
import { TableNames } from '@/storage/TableNames'
import { UserEventNames } from '@/user/UserEventNames'
import type { IDataSynchronizer } from './IDataSynchronizer'
import type { ISyncChangeProcessor } from './ISyncChangeProcessor'
import type { ISyncScheduler } from './ISyncScheduler'
import type { ISyncTableRegistry } from './ISyncTableRegistry'
import { asCoverPath, asFilePath } from './syncPaths'
import type { SyncState } from './syncState'
import type { SyncRecord } from './sync-source/types'
import type { SyncSourceId } from './sync-source/types'
import type { IFileStorage } from './sync-source'
import { SyncSourceStore } from './SyncSourceStore'
import { isPlainObject, keepLocalExtract } from './tables/syncTableHelpers'

export type DataSynchronizerDeps = {
  events: IEventEmitter
  account: IAccount
  settings: ICloudSyncSettings
  canSync: (user: unknown) => boolean
  processor: ISyncChangeProcessor
  files?: IFileStorage
  scheduler: ISyncScheduler
  registry: ISyncTableRegistry
  deletedDataStorage: DeletedDataStorage
  storage: IStorage
  bookResolver: BookSyncResolver
  sourceStore?: SyncSourceStore
  initialSource?: SyncSourceId
  createFiles?: (source: SyncSourceId) => IFileStorage
  createProcessor?: (files: IFileStorage) => ISyncChangeProcessor
}

const hasText = (value: unknown) => typeof value === 'string' && value.trim().length > 0

const isResourceTable = (tableName: string) =>
  tableName.toLowerCase() === TableNames.ResourceTableName

const bookWasOnCloud = (resource: unknown) => {
  if (!resource || typeof resource !== 'object') {
    return false
  }
  const row = resource as {
    filePath?: unknown
    customFileId?: unknown
    fileSynced?: unknown
  }
  return (
    syncedServerTime(resource) !== undefined ||
    hasText(row.filePath) ||
    hasText(row.customFileId) ||
    row.fileSynced === true
  )
}

const isOwned = (value: Record<string, unknown>, ownerId?: string) =>
  isNullOrWhiteSpace(String(value.ownerId ?? '')) || String(value.ownerId) === String(ownerId ?? '')

/** Only a stamp written by the processor counts as pushed. */
const unstamped = (value: Record<string, unknown>) => {
  const payload = { ...value }
  delete payload.serverTime
  return payload
}

const syncingKey = (tableName: string, key: string) => `${tableName}-${key}`

/** How long new books wait for cover extraction that makes no progress. */
export const extractWaitLimitMs = 30_000

export const SYNC_TABLES = [
  TableNames.MarksTableName,
  TableNames.TranslatesTableName,
  TableNames.ExplainsTableName,
  TableNames.LookupsTableName,
  TableNames.LlmChatsTableName,
  TableNames.LlmMessagesTableName,
  TableNames.LlmLastChatsTableName,
  TableNames.ReadingProgressTableName,
  TableNames.SegmentSummariesTableName,
  TableNames.ResourceQuestionsTableName,
  TableNames.BookGlossaryTableName,
  TableNames.ReadingContextsTableName,
  TableNames.TranslateHintsTableName,
  TableNames.FulltextTranslationsTableName,
  TableNames.ResourceSettingsTableName,
  TableNames.FolderTableName,
  TableNames.ResourceTableName,
]

/**
 * Host synchronizer. Remote pull/push go through {@link ISyncChangeProcessor}.
 * Local apply, tombstones, and `serverTime` stay here.
 */
export class DataSynchronizer implements IDataSynchronizer {
  private isStopped = true
  private currentState: SyncState = 'unstart'
  private markInitialized: () => void = () => {}
  private readonly initialized = new Promise<void>((resolve) => {
    this.markInitialized = resolve
  })
  private syncHoldCount = 0
  private readonly pendingTableChanges = new Set<Promise<void>>()
  private readonly dirtyTableNamesDuringSync = new Set<string>()
  private processor: ISyncChangeProcessor
  private currentFiles?: IFileStorage
  private readonly sourceStore: SyncSourceStore
  private readonly awaitingExtract = new Set<string>()
  private readonly expiredExtract = new Set<string>()
  private extractTimer: ReturnType<typeof setTimeout> | undefined
  private stopWatchingExtract: (() => void) | undefined

  constructor(private readonly deps: DataSynchronizerDeps) {
    this.processor = deps.processor
    this.currentFiles = deps.files
    this.sourceStore = deps.sourceStore ?? new SyncSourceStore(deps.storage.kv)
  }

  get syncTables() {
    return SYNC_TABLES
  }

  get state(): SyncState {
    return this.currentState
  }

  get isSyncStopped() {
    return this.isStopped
  }

  get isSyncHeld() {
    return this.syncHoldCount > 0
  }

  get source() {
    return this.sourceStore.source
  }

  /** File storage of the current sync source. */
  get files() {
    return this.currentFiles
  }

  allowsSyncPlan = (user: unknown) => this.deps.canSync(user)

  initialize = async () => {
    try {
      await this.deps.settings.hydrate()
      await this.sourceStore.hydrate()
      if (this.deps.initialSource) {
        await this.sourceStore.setSource(this.deps.initialSource)
      }
      await this.applyUserPrefs()
      this.bindEvents()
    } finally {
      this.markInitialized()
    }
  }

  startIfEnabled = async () => {
    await this.initialized
    if (await this.getEnableCloudDataSync()) {
      await this.start()
    }
  }

  start = async () => {
    this.isStopped = false
    this.deps.scheduler.start()
  }

  stop = async () => {
    this.isStopped = true
    this.deps.scheduler.stop()
    this.currentState = 'stopped'
  }

  dispose = async () => {
    this.unbindEvents()
    this.isStopped = true
    this.deps.scheduler.stop()
  }

  holdSync = () => {
    this.syncHoldCount += 1
  }

  releaseSync = async () => {
    await this.waitForTableChanges()
    this.syncHoldCount = Math.max(0, this.syncHoldCount - 1)
    if (this.syncHoldCount === 0 && !this.isStopped) {
      await this.deps.scheduler.runNow()
    }
  }

  onAppForeground = () => {
    this.deps.scheduler.onAppForeground()
  }

  switchSource = async (source: SyncSourceId) => {
    if (source === this.sourceStore.source) {
      return
    }
    if (!this.deps.createFiles || !this.deps.createProcessor) {
      throw new Error('Sync source switching is not configured')
    }
    this.holdSync()
    const previousWatermark = this.deps.settings.maxDataUpdateTime
    try {
      const files = this.deps.createFiles(source)
      const processor = this.deps.createProcessor(files)
      await this.deps.bookResolver.refresh()
      const records = await this.collectAllLocal()
      await this.dropMissingPaths(records, files)
      await this.pushRecords(processor, records)
      await this.deps.settings.setMaxDataUpdateTime(undefined)
      const pulled = await processor.pull()
      await this.applyRecords(pulled)
      await this.deps.bookResolver.refresh()
      await this.pushRecords(processor, await this.collectAllLocal())
      this.processor = processor
      this.currentFiles = files
      await this.sourceStore.setSource(source)
    } catch (error) {
      await this.deps.settings.setMaxDataUpdateTime(previousWatermark)
      throw error
    } finally {
      await this.waitForTableChanges()
      this.syncHoldCount = Math.max(0, this.syncHoldCount - 1)
    }
  }

  synchronize = async () => {
    if (this.currentState === 'syncing') {
      return
    }
    this.currentState = 'syncing'
    this.dirtyTableNamesDuringSync.clear()
    this.deps.events.emit(CloudSyncEvents.CloudDataSynchronizing)
    try {
      await this.synchronizeTables()
      this.currentState = 'synced'
    } catch (error) {
      console.log('data sync failed', error)
      this.currentState = 'exception'
    }
    this.deps.events.emit(CloudSyncEvents.FinishCloudDataSynchronize)
    const needResync = this.dirtyTableNamesDuringSync.size > 0
    this.dirtyTableNamesDuringSync.clear()
    if (needResync && !this.isStopped && this.syncHoldCount === 0) {
      setTimeout(() => {
        void this.deps.scheduler.runNow()
      }, 0)
    }
    const scheduler = this.deps.scheduler as ISyncScheduler & { afterSynchronize?: () => void }
    scheduler.afterSynchronize?.()
  }

  private bindEvents = () => {
    this.deps.events.on(EventNames.TableDataChange, this.onTableDataChange)
    this.deps.events.on(CloudSyncEvents.EnableCloudDataSyncChange, this.onEnableCloudDataSyncChange)
    this.deps.events.on(UserEventNames.LoginSuccessfully, this.onLoginSuccessfully)
    this.deps.events.on(UserEventNames.RefreshUserSuccessfully, this.onUserRefreshed)
    this.deps.events.on(UserEventNames.Logout, this.onLogout)
    this.stopWatchingExtract = onExtractSettled(this.onExtractDone)
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onDocumentVisibilityChange)
    }
  }

  private unbindEvents = () => {
    this.deps.events.off(EventNames.TableDataChange, this.onTableDataChange)
    this.deps.events.off(CloudSyncEvents.EnableCloudDataSyncChange, this.onEnableCloudDataSyncChange)
    this.deps.events.off(UserEventNames.LoginSuccessfully, this.onLoginSuccessfully)
    this.deps.events.off(UserEventNames.RefreshUserSuccessfully, this.onUserRefreshed)
    this.deps.events.off(UserEventNames.Logout, this.onLogout)
    this.stopWatchingExtract?.()
    clearTimeout(this.extractTimer)
    this.extractTimer = undefined
    this.awaitingExtract.clear()
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onDocumentVisibilityChange)
    }
  }

  private onDocumentVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return
    }
    this.onAppForeground()
  }

  private onLoginSuccessfully = async () => {
    await this.applyUserPrefs()
  }

  private onUserRefreshed = async () => {
    await this.applyUserPrefs()
    const token = (await this.deps.account.getUser())?.accessToken ?? ''
    const scheduler = this.deps.scheduler as ISyncScheduler & { noteAccessToken?: (token: string) => void }
    scheduler.noteAccessToken?.(token)
  }

  private applyUserPrefs = async () => {
    const user = await this.deps.account.getUser()
    if (!user) {
      return
    }
    await this.deps.settings.applyAccountPrefs(user)
  }

  private onLogout = async () => {
    await this.stop()
  }

  private onEnableCloudDataSyncChange = async (value: boolean) => {
    if (value) {
      await this.start()
      return
    }
    await this.stop()
  }

  private onTableDataChange = (
    tableName: string,
    action: TableDataChangeAction,
    value: TableDataChangePayload,
    from?: StorageOrigin,
  ) => {
    const task = this.handleTableDataChange(tableName, action, value, from)
    this.pendingTableChanges.add(task)
    void task.finally(() => {
      this.pendingTableChanges.delete(task)
    })
  }

  private waitForTableChanges = async () => {
    while (this.pendingTableChanges.size > 0) {
      await Promise.all([...this.pendingTableChanges])
    }
  }

  private handleTableDataChange = async (
    tableName: string,
    action: TableDataChangeAction,
    value: TableDataChangePayload,
    from?: StorageOrigin,
  ) => {
    if (from === 'server' || !this.checkAllowTableSync(tableName)) {
      return
    }
    if (!value?.key || value.key === 'undefined') {
      return
    }
    if (this.currentState === 'syncing') {
      this.dirtyTableNamesDuringSync.add(tableName.toLowerCase())
    }
    try {
      if (action === 'delete') {
        if (await this.shouldRecordDeleteTombstone(tableName, value)) {
          await this.deps.deletedDataStorage.setItems(tableName, [value.key])
        }
      }
      if (
        tableName !== TableNames.ReadingProgressTableName &&
        this.currentState !== 'syncing' &&
        this.syncHoldCount === 0
      ) {
        await this.deps.scheduler.runNow()
      }
    } catch {
      // Keep the poller alive after a single table change failure.
    }
  }

  private synchronizeTables = async () => {
    if (!(await this.getEnableCloudDataSync())) {
      this.deps.events.emit(CloudSyncEvents.FinishCloudDataSynchronize)
      return
    }
    await this.resetLegacySync()
    await this.deps.bookResolver.refresh()
    const pulled = await this.processor.pull()
    await this.applyRecords(pulled)
    await this.deps.bookResolver.refresh()
    await this.pushRecords(this.processor, await this.collectOutgoing())
  }

  /** Once per account: forget legacy sync state so local data moves to the new storage. */
  private resetLegacySync = async () => {
    const ownerId = await this.deps.account.getOwnerId()
    if (await this.sourceStore.hasResetLegacySync(ownerId)) {
      return
    }
    for (const tableName of this.syncTables) {
      const driver = this.deps.registry.get(tableName)
      if (!driver) {
        continue
      }
      const isResource = isResourceTable(tableName)
      for (const [key, value] of await driver.list(ownerId)) {
        if (!isPlainObject(value) || !isOwned(value, ownerId)) {
          continue
        }
        if (isResource) {
          if (value.serverTime || value.fileSynced || value.remoteResourceId || value.revokedRemoteResourceId) {
            await driver.set(
              ownerId,
              key,
              {
                ...value,
                serverTime: null,
                fileSynced: false,
                remoteResourceId: undefined,
                revokedRemoteResourceId: undefined,
              },
              'server',
            )
          }
        } else if (value.serverTime) {
          await driver.set(ownerId, key, { ...value, serverTime: null }, 'server')
        }
      }
    }
    await this.deps.settings.setMaxDataUpdateTime(undefined)
    await this.sourceStore.markLegacySyncReset(ownerId)
  }

  /** Recorded paths belong to the previous storage. Dropping the missing ones makes the push upload them. */
  private dropMissingPaths = async (records: SyncRecord[], files: IFileStorage) => {
    const keep = async (path: string | undefined) => (path && (await files.hasFile(path)) ? path : undefined)
    for (const { tableName, payload } of records) {
      if (isResourceTable(tableName) && isPlainObject(payload)) {
        payload.filePath = await keep(asFilePath(payload.filePath))
        payload.coverPath = await keep(asCoverPath(payload.coverPath))
      }
    }
  }

  private pushRecords = async (processor: ISyncChangeProcessor, records: SyncRecord[]) => {
    if (records.length === 0) {
      return
    }
    await this.markSyncing(records)
    try {
      await processor.push(records)
    } finally {
      await this.finishPush(records)
    }
  }

  private isIncluded = (resource: Record<string, unknown>) =>
    this.deps.bookResolver.isIncluded(resource as Resource, this.deps.settings.bookSyncScope)

  private applyRecords = async (records: SyncRecord[]) => {
    const ownerId = await this.deps.account.getOwnerId()
    const tombstones = new Map<string, Set<string>>()
    const hasPendingDelete = async (tableName: string, key: string) => {
      const cacheKey = tableName.toLowerCase()
      let keys = tombstones.get(cacheKey)
      if (!keys) {
        keys = new Set(await this.deps.deletedDataStorage.listKeys(tableName))
        tombstones.set(cacheKey, keys)
      }
      return keys.has(key)
    }
    for (const record of records) {
      const driver = this.deps.registry.get(record.tableName)
      if (!driver) {
        continue
      }
      try {
        if (record.deleted) {
          await driver.delete(ownerId, record.key, 'server')
          continue
        }
        if (await hasPendingDelete(record.tableName, record.key)) {
          continue
        }
        const isResource = isResourceTable(record.tableName)
        if (isResource && isPlainObject(record.payload) && record.payload.allowSync === false) {
          await this.applyRemoteOptOut(ownerId, record.key, driver)
          continue
        }
        const next = await driver.fromPayload(record.key, record.payload)
        if (!next || !isPlainObject(next.value)) {
          continue
        }
        next.value.serverTime = new Date(record.updatedAt).toISOString()
        next.value.ownerId = ownerId || next.value.ownerId
        if (isResource) {
          const stored = await driver.get(ownerId, next.key)
          const existing = isPlainObject(stored) ? stored : undefined
          const isOptOutPending = this.isOptOutPending(existing)
          next.value.fileSynced = !isOptOutPending
          const isExtractKept =
            existing !== undefined &&
            this.isIncluded(existing) &&
            keepLocalExtract(next.value as Resource, existing as Resource)
          if (isOptOutPending || isExtractKept) {
            next.value.serverTime = null
          }
        }
        await driver.set(ownerId, next.key, next.value, 'server')
      } catch {
        continue
      }
    }
  }

  /** A local opt-out that has not been pushed must survive a newer remote edit. */
  private isOptOutPending = (existing: Record<string, unknown> | undefined) => {
    return (
      existing !== undefined &&
      !existing.serverTime &&
      existing.fileSynced === false &&
      hasText(existing.filePath) &&
      !this.isIncluded(existing)
    )
  }

  private applyRemoteOptOut = async (
    ownerId: string,
    key: string,
    driver: NonNullable<ReturnType<ISyncTableRegistry['get']>>,
  ) => {
    const existing = await driver.get(ownerId, key)
    const resource = isPlainObject(existing) ? existing : undefined
    if (resource) {
      await driver.set(
        ownerId,
        key,
        { ...resource, filePath: undefined, coverPath: undefined, fileSynced: false },
        'server',
      )
    }
    await patchResourceSettings(
      this.deps.storage.kv,
      { simpleId: typeof resource?.simpleId === 'string' ? resource.simpleId : undefined },
      'sync',
      { allowSync: false },
      'server',
    )
  }

  private collectOutgoing = async () => this.collectRecords(false)

  private collectAllLocal = async () => this.collectRecords(true)

  /** An included book with a local file that has not reached sync storage. */
  private lacksSyncedFile = (value: Record<string, unknown>) =>
    Boolean(value.handle) &&
    !hasText(value.filePath) &&
    !hasText(value.customFileId) &&
    this.isIncluded(value)

  /** A first push waits for queued extraction, so other devices get the cover and metadata with it. */
  private shouldAwaitExtract = (key: string, value: Record<string, unknown>) => {
    if (
      !isExtractPending(key) ||
      this.expiredExtract.has(key) ||
      !this.lacksSyncedFile(value) ||
      !needsResourceExtract(value as Resource)
    ) {
      return false
    }
    this.awaitingExtract.add(key)
    this.armExtractTimer()
    return true
  }

  private armExtractTimer = () => {
    if (this.extractTimer !== undefined || this.awaitingExtract.size === 0) {
      return
    }
    this.extractTimer = setTimeout(() => {
      this.extractTimer = undefined
      this.awaitingExtract.forEach((key) => this.expiredExtract.add(key))
      this.awaitingExtract.clear()
      this.requestSync()
    }, extractWaitLimitMs)
  }

  private onExtractDone = (key: string) => {
    this.expiredExtract.delete(key)
    const wasAwaited = this.awaitingExtract.delete(key)
    clearTimeout(this.extractTimer)
    this.extractTimer = undefined
    this.armExtractTimer()
    if (wasAwaited) {
      this.requestSync()
    }
  }

  private requestSync = () => {
    if (this.currentState === 'syncing') {
      this.dirtyTableNamesDuringSync.add(TableNames.ResourceTableName)
      return
    }
    if (!this.isStopped && this.syncHoldCount === 0) {
      void this.deps.scheduler.runNow().catch(() => undefined)
    }
  }

  private collectRecords = async (allRows: boolean) => {
    const ownerId = await this.deps.account.getOwnerId()
    const outgoing: SyncRecord[] = []
    for (const tableName of this.syncTables) {
      const driver = this.deps.registry.get(tableName)
      if (!driver) {
        continue
      }
      const isResource = isResourceTable(tableName)
      const rows = await driver.list(ownerId)
      for (const [key, value] of rows) {
        if (!isPlainObject(value)) {
          continue
        }
        if (allRows) {
          if (isResource && !this.isIncluded(value)) {
            continue
          }
        } else if (
          !isOwned(value, ownerId) ||
          (value.serverTime && !(isResource && this.lacksSyncedFile(value)))
        ) {
          continue
        } else if (isResource && this.shouldAwaitExtract(key, value)) {
          continue
        }
        outgoing.push({
          tableName,
          key,
          payload: unstamped(value),
          updatedAt: Date.now(),
          deleted: false,
        })
      }
      for (const key of await this.deps.deletedDataStorage.listKeys(tableName)) {
        outgoing.push({
          tableName,
          key,
          updatedAt: Date.now(),
          deleted: true,
        })
      }
    }
    return outgoing
  }

  private markSyncing = async (records: SyncRecord[]) => {
    for (const record of records) {
      if (record.deleted) {
        continue
      }
      await this.deps.storage.kv.set(
        TableNames.SyncingDatasTableName,
        syncingKey(record.tableName, record.key),
        '1',
        'server',
      )
    }
  }

  private finishPush = async (records: SyncRecord[]) => {
    const ownerId = await this.deps.account.getOwnerId()
    const deletedByTable = new Map<string, string[]>()
    for (const record of records) {
      const payload = isPlainObject(record.payload) ? record.payload : {}
      const serverTime = syncedServerTime(payload)
      if (record.deleted) {
        if (serverTime) {
          const keys = deletedByTable.get(record.tableName) ?? []
          keys.push(record.key)
          deletedByTable.set(record.tableName, keys)
        }
        continue
      }
      const markerKey = syncingKey(record.tableName, record.key)
      const marker = await this.deps.storage.kv.get(TableNames.SyncingDatasTableName, markerKey)
      if (marker) {
        await this.deps.storage.kv.delete(TableNames.SyncingDatasTableName, markerKey, 'server')
      }
      const isResource = isResourceTable(record.tableName)
      if (!serverTime || (!marker && !isResource)) {
        continue
      }
      const driver = this.deps.registry.get(record.tableName)
      const current = await driver?.get(ownerId, record.key)
      if (!driver || !isPlainObject(current)) {
        continue
      }
      const next: Record<string, unknown> = { ...current }
      if (isResource) {
        // The remote files changed even when a local edit arrived mid-push.
        next.filePath = payload.filePath
        next.coverPath = payload.coverPath
      }
      if (marker) {
        next.serverTime = serverTime
        next.ownerId = ownerId || current.ownerId
        if (isResource) {
          next.fileSynced = payload.fileSynced === true
        }
      }
      await driver.set(ownerId, record.key, next, 'server')
    }
    for (const [tableName, keys] of deletedByTable) {
      await this.deps.deletedDataStorage.deleteItems(tableName, keys)
    }
  }

  private checkAllowTableSync = (tableName: string) =>
    (this.syncTables as readonly string[]).includes(tableName.toLowerCase())

  private shouldRecordDeleteTombstone = async (tableName: string, value: TableDataChangePayload) => {
    if (await this.isCloudDataSyncSwitchOn()) {
      return true
    }
    if (tableName.toLowerCase() === TableNames.ResourceTableName) {
      return bookWasOnCloud(value.resource)
    }
    return syncedServerTime(value) !== undefined
  }

  private isCloudDataSyncSwitchOn = async () => {
    const user = await this.deps.account.getUser()
    return user?.enableCloudDataSync === true
  }

  private getEnableCloudDataSync = async () => {
    const user = await this.deps.account.getUser()
    if (user?.enableCloudDataSync !== true) {
      return false
    }
    return this.deps.canSync(user)
  }
}
