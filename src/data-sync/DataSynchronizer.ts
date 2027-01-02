import { EventNames, type IEventEmitter } from '@foxycape/core/kernal'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import type { IAccount } from '@/account'
import type { BookSyncResolver } from '@/cloud/BookSyncResolver'
import { CloudSyncEvents } from '@/cloud/CloudSyncEvents'
import type { ICloudSyncSettings } from '@/cloud/ICloudSyncSettings'
import type { DeletedDataStorage } from '@/cloud/DeletedDataStorage'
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
import type { SyncState } from './syncState'
import type { SyncRecord } from './sync-source/types'
import type { SyncSourceId } from './sync-source/types'
import type { IFileStorage } from './sync-source'
import { SyncSourceStore } from './SyncSourceStore'

export type DataSynchronizerDeps = {
  events: IEventEmitter
  account: IAccount
  settings: ICloudSyncSettings
  canSync: (user: unknown) => boolean
  processor: ISyncChangeProcessor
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

type OfficialUploadedResource = {
  remoteResourceId: string
  size: number
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const hasText = (value: unknown) => typeof value === 'string' && value.trim().length > 0

const bookWasOnCloud = (resource: unknown) => {
  if (!resource || typeof resource !== 'object') {
    return false
  }
  const row = resource as {
    remoteResourceId?: unknown
    customFileId?: unknown
    fileSynced?: unknown
  }
  return (
    syncedServerTime(resource) !== undefined ||
    hasText(row.remoteResourceId) ||
    hasText(row.customFileId) ||
    row.fileSynced === true
  )
}

const isOfficialUploadedResource = (value: unknown): value is OfficialUploadedResource => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const resource = value as { remoteResourceId?: unknown; size?: unknown }
  return (
    typeof resource.remoteResourceId === 'string' &&
    resource.remoteResourceId.length > 0 &&
    typeof resource.size === 'number' &&
    Number.isFinite(resource.size)
  )
}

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

const needsPush = (value: unknown, ownerId?: string) =>
  isPlainObject(value) &&
  !value.serverTime &&
  (isNullOrWhiteSpace(String(value.ownerId ?? '')) || String(value.ownerId) === String(ownerId ?? ''))

const syncingKey = (tableName: string, key: string) => `${tableName}-${key}`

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
  private readonly sourceStore: SyncSourceStore

  constructor(private readonly deps: DataSynchronizerDeps) {
    this.processor = deps.processor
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
      const snapshot = await this.collectAllLocal()
      if (snapshot.length > 0) {
        await this.markSyncing(snapshot)
        await processor.push(snapshot)
        await this.finishPush(snapshot)
      }
      await this.deps.settings.setMaxDataUpdateTime(undefined)
      const pulled = await processor.pull()
      await this.applyRecords(pulled)
      await this.deps.bookResolver.refresh()
      const outgoing = await this.collectAllLocal()
      if (outgoing.length > 0) {
        await this.markSyncing(outgoing)
        await processor.push(outgoing)
        await this.finishPush(outgoing)
      }
      this.processor = processor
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
    } catch {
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
        await this.adjustOfficialUsageOnLocalDelete(tableName, value.resource)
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
    await this.deps.bookResolver.refresh()
    const pulled = await this.processor.pull()
    await this.applyRecords(pulled)
    await this.deps.bookResolver.refresh()
    const outgoing = await this.collectOutgoing()
    if (outgoing.length === 0) {
      return
    }
    await this.markSyncing(outgoing)
    await this.processor.push(outgoing)
    await this.finishPush(outgoing)
  }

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
        if (
          record.tableName.toLowerCase() === TableNames.ResourceTableName &&
          isPlainObject(record.payload) &&
          record.payload.allowSync === false
        ) {
          await this.applyRemoteOptOut(ownerId, record.key, driver)
          continue
        }
        const next = await driver.fromPayload(record.key, record.payload)
        if (!next || !isPlainObject(next.value)) {
          continue
        }
        next.value.serverTime = new Date(record.updatedAt).toISOString()
        next.value.ownerId = ownerId || next.value.ownerId
        if (record.tableName.toLowerCase() === TableNames.ResourceTableName) {
          next.value.fileSynced = true
        }
        await driver.set(ownerId, next.key, next.value, 'server')
      } catch {
        continue
      }
    }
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
        { ...resource, remoteResourceId: undefined, fileSynced: false },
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

  private collectRecords = async (allRows: boolean) => {
    const ownerId = await this.deps.account.getOwnerId()
    const outgoing: SyncRecord[] = []
    for (const tableName of this.syncTables) {
      const driver = this.deps.registry.get(tableName)
      if (!driver) {
        continue
      }
      const rows = await driver.list(ownerId)
      for (const [key, value] of rows) {
        const isResource = tableName.toLowerCase() === TableNames.ResourceTableName
        if (
          !allRows &&
          !needsPush(value, ownerId) &&
          !(isResource && lacksOfficialCloudFile(value, ownerId))
        ) {
          continue
        }
        outgoing.push({
          tableName,
          key,
          payload: value,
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
      if (record.deleted) {
        const keys = deletedByTable.get(record.tableName) ?? []
        keys.push(record.key)
        deletedByTable.set(record.tableName, keys)
        continue
      }
      const marker = await this.deps.storage.kv.get(
        TableNames.SyncingDatasTableName,
        syncingKey(record.tableName, record.key),
      )
      await this.deps.storage.kv.delete(
        TableNames.SyncingDatasTableName,
        syncingKey(record.tableName, record.key),
        'server',
      )
      if (!marker) {
        continue
      }
      const driver = this.deps.registry.get(record.tableName)
      if (!driver) {
        continue
      }
      const current = await driver.get(ownerId, record.key)
      if (!isPlainObject(current) || current.serverTime) {
        continue
      }
      const serverTime = isPlainObject(record.payload) ? record.payload.serverTime : undefined
      current.serverTime = serverTime ?? new Date().toISOString()
      current.ownerId = ownerId || current.ownerId
      if (record.tableName.toLowerCase() === TableNames.ResourceTableName) {
        if (isPlainObject(record.payload)) {
          const remoteResourceId = record.payload.remoteResourceId
          if (typeof remoteResourceId === 'string' && remoteResourceId.trim()) {
            current.remoteResourceId = remoteResourceId.trim()
          }
          current.fileSynced = true
          delete current.revokedRemoteResourceId
        }
      }
      await driver.set(ownerId, record.key, current, 'server')
    }
    for (const [tableName, keys] of deletedByTable) {
      await this.deps.deletedDataStorage.deleteItems(tableName, keys)
    }
  }

  private adjustOfficialUsageOnLocalDelete = async (tableName: string, resource: unknown) => {
    if (tableName.toLowerCase() !== TableNames.ResourceTableName) {
      return
    }
    if (!isOfficialUploadedResource(resource)) {
      return
    }
    if (!(await this.getEnableCloudDataSync())) {
      return
    }
    await this.deps.account.adjustCurrentFileLength(-resource.size)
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
