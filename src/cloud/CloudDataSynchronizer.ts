import { EventNames, type IEventEmitter } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IAccount } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import type { IFileVisitor } from '@/fileVisitor'
import type { IObjectBackend } from '@/object-store'
import type { IGlobalWorker } from '@/workers'
import type { IStorage } from '@/storage/IStorage'
import {
  syncedServerTime,
  type TableDataChangeAction,
  type TableDataChangePayload,
} from '@/stores/vue/vueStorageShared'
import type { StorageOrigin } from '@/storage/IStorage'
import { TableNames } from '@/stores/TableNames'
import { UserEventNames } from '@/user/UserEventNames'
import { BookSyncResolver } from './BookSyncResolver'
import { CloudAssistant } from './CloudAssistant'
import { CloudSyncEvents } from './CloudSyncEvents'
import type { ICloudSyncSettings } from './ICloudSyncSettings'
import { DeletedDataStorage } from './DeletedDataStorage'
import type { IDataSynchronizer, SyncState } from './IDataSynchronizer'
import { SynchronizedDataConvert } from './SynchronizedDataConvert'
import { SynchronizedExecuter } from './SynchronizedExecuter'
import { SyncPullSchedule } from './SyncPullSchedule'
import { SyncTableRegistry } from './SyncTableRegistry'

export type CloudDataSynchronizerDeps = {
  events: IEventEmitter
  apiClient: IApiClient
  httpClient: IHttpClient
  storage: IStorage
  account: IAccount
  objectBackend: IObjectBackend
  fileVisitor: IFileVisitor
  globalWorker?: IGlobalWorker
  settings: ICloudSyncSettings
  /** Paid-plan check supplied by the host. The synchronizer does not know plan types. */
  canSync: (user: unknown) => boolean
}

type OfficialUploadedResource = {
  remoteResourceId: string
  size: number
}

const hasText = (value: unknown) => typeof value === 'string' && value.trim().length > 0

/**
 * A book still occupies the cloud when its metadata matches the server,
 * or a cloud file id survived a later local edit that cleared `serverTime`.
 */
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

const SYNC_TABLES = [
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
 * Official cloud sync. {@link SyncPullSchedule} decides when to pull.
 * Local edits still sync through the same path. Book-scoped rows follow {@link isBookInSyncSet}.
 */
export class CloudDataSynchronizer implements IDataSynchronizer {
  private isStopped = true
  private currentState: SyncState = 'unstart'
  private markInitialized: () => void = () => {}
  private readonly initialized = new Promise<void>((resolve) => {
    this.markInitialized = resolve
  })
  private syncHoldCount = 0
  private readonly pendingTableChanges = new Set<Promise<void>>()
  private readonly dirtyTableNamesDuringSync = new Set<string>()
  private readonly deletedDataStorage: DeletedDataStorage
  private readonly registry: SyncTableRegistry
  private readonly bookResolver: BookSyncResolver
  private readonly pullSchedule: SyncPullSchedule
  private executer?: SynchronizedExecuter
  private cloudAssistant?: CloudAssistant

  constructor(private readonly deps: CloudDataSynchronizerDeps) {
    this.deletedDataStorage = new DeletedDataStorage({
      deletedItems: deps.storage.deletedItem,
      owner: deps.account,
    })
    this.registry = new SyncTableRegistry(deps.storage, deps.account)
    this.bookResolver = new BookSyncResolver(deps.storage, deps.account)
    this.pullSchedule = new SyncPullSchedule({
      apiClient: deps.apiClient,
      run: () => this.runScheduledSync(),
      isStopped: () => this.isStopped,
      isSyncing: () => this.currentState === 'syncing',
      needsRetry: () => this.currentState === 'exception',
    })
  }

  get syncTables() {
    return SYNC_TABLES
  }

  get state() {
    return this.currentState
  }

  allowsSyncPlan = (user: unknown) => this.deps.canSync(user)

  revokeOfficialFiles = async (resources: readonly { remoteResourceId?: string }[]) => {
    await this.getCloudAssistant().revokeOfficialFiles(resources)
  }

  initialize = async () => {
    try {
      await this.deps.settings.hydrate()
      await this.applyUserPrefs()
      this.bindEvents()
    } finally {
      this.markInitialized()
    }
  }

  /**
   * Start sync after the shelf has finished loading.
   * No-ops when cloud sync is off or the account cannot use it.
   */
  startIfEnabled = async () => {
    await this.initialized
    if (await this.getEnableCloudDataSync()) {
      await this.start()
    }
  }

  start = async () => {
    this.isStopped = false
    const token = (await this.deps.account.getUser())?.accessToken ?? ''
    this.pullSchedule.start(token)
  }

  stop = async () => {
    this.isStopped = true
    this.pullSchedule.stop()
    this.currentState = 'stopped'
  }

  /** Resume the listen stream and pull once after the app returns to the foreground. */
  onAppForeground = () => {
    this.pullSchedule.onAppForeground()
  }

  dispose = async () => {
    this.unbindEvents()
    this.isStopped = true
    this.pullSchedule.stop()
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
    this.pullSchedule.noteAccessToken(token)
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

  /**
   * Defer event-driven sync until {@link releaseSync}. Tombstones are still recorded.
   */
  holdSync = () => {
    this.syncHoldCount += 1
  }

  /**
   * Wait until in-flight table-change handlers have stored their tombstones, then sync once.
   */
  releaseSync = async () => {
    await this.waitForTableChanges()
    this.syncHoldCount = Math.max(0, this.syncHoldCount - 1)
    if (this.syncHoldCount === 0 && !this.isStopped) {
      await this.autoSync()
    }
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
    await this.deps.storage.kv.delete(TableNames.SyncedTablesTableName, tableName, 'server')
    if (this.currentState === 'syncing') {
      this.dirtyTableNamesDuringSync.add(tableName.toLowerCase())
    }
    try {
      if (action === 'delete') {
        if (await this.shouldRecordDeleteTombstone(tableName, value)) {
          await this.deletedDataStorage.setItems(tableName, [value.key])
        }
        await this.adjustOfficialUsageOnLocalDelete(tableName, value.resource)
      }
      if (
        tableName !== TableNames.ReadingProgressTableName &&
        this.currentState !== 'syncing' &&
        this.syncHoldCount === 0
      ) {
        await this.autoSync()
      }
    } catch {
      // Keep the poller alive after a single table change failure.
    }
  }

  private autoSync = async () => {
    await this.pullSchedule.runNow()
  }

  private runScheduledSync = async () => {
    if (this.isStopped || this.syncHoldCount > 0) {
      return
    }
    try {
      await this.synchronize()
    } catch (error) {
      console.log('autoSync e', error)
    }
  }

  private synchronize = async () => {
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
        void this.autoSync()
      }, 0)
    }
    this.pullSchedule.afterSynchronize()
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

  /**
   * Sync on: every local delete is a tombstone, including a dirty row whose
   * `serverTime` was cleared before the edit was pushed.
   * Sync off: only rows that already reached the cloud, so a later enable can push the delete.
   */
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

  private getCloudAssistant = () => {
    if (!this.cloudAssistant) {
      this.cloudAssistant = new CloudAssistant({
        objectBackend: this.deps.objectBackend,
        storage: this.deps.storage,
        account: this.deps.account,
        fileVisitor: this.deps.fileVisitor,
        globalWorker: this.deps.globalWorker,
        events: this.deps.events,
      })
    }
    return this.cloudAssistant
  }

  private getExecuter = () => {
    if (!this.executer) {
      const cloudAssistant = this.getCloudAssistant()
      const convert = new SynchronizedDataConvert({
        cloudAssistant,
        bookResolver: this.bookResolver,
        getScope: () => this.deps.settings.bookSyncScope,
      })
      this.executer = new SynchronizedExecuter({
        apiClient: this.deps.apiClient,
        httpClient: this.deps.httpClient,
        kv: this.deps.storage.kv,
        account: this.deps.account,
        registry: this.registry,
        deletedDataStorage: this.deletedDataStorage,
        convert,
        settings: this.deps.settings,
        bookResolver: this.bookResolver,
      })
    }
    return this.executer
  }

  private synchronizeTables = async (
    continuation = false,
    skippedResourceKeys: Set<string> = new Set(),
  ) => {
    if (!(await this.getEnableCloudDataSync())) {
      this.deps.events.emit(CloudSyncEvents.FinishCloudDataSynchronize)
      return
    }
    await this.bookResolver.refresh()
    const tableNames = this.syncTables.filter((name) => this.registry.get(name))
    const syncedTableNames = [
      ...((await this.deps.storage.kv.getAll<string>(TableNames.SyncedTablesTableName)) ?? new Map()).keys(),
    ]
    const deletedTableNames = await this.deletedDataStorage.listTableNames()
    const requireSyncTableNames = tableNames.filter(
      (item) => !syncedTableNames.includes(item) || deletedTableNames.includes(item),
    )
    const executer = this.getExecuter()
    await executer.executePullData()
    await this.bookResolver.refresh()
    const resourceTableName = tableNames.find(
      (name) => name.toLowerCase() === TableNames.ResourceTableName,
    )
    const scope = this.deps.settings.bookSyncScope
    const resourceNeedsPush =
      this.bookResolver.hasBookMissingCloudFile(scope) ||
      this.bookResolver.hasUnpushedResource(scope)
    if (
      resourceTableName &&
      !requireSyncTableNames.some((name) => name.toLowerCase() === TableNames.ResourceTableName) &&
      resourceNeedsPush
    ) {
      requireSyncTableNames.push(resourceTableName)
    }
    if (requireSyncTableNames.length > 0) {
      const { continue: continueSync } = await executer.executePushData(requireSyncTableNames, {
        skipPendingCloudFile: continuation,
        skippedResourceKeys,
      })
      if (continueSync) {
        await this.synchronizeTables(true, skippedResourceKeys)
        return
      }
    }
    for (const tableName of requireSyncTableNames) {
      if (!this.dirtyTableNamesDuringSync.has(tableName.toLowerCase())) {
        await this.deps.storage.kv.set(
          TableNames.SyncedTablesTableName,
          tableName,
          tableName,
          'server',
        )
      }
    }
  }
}
