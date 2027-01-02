import type { IEventEmitter } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IAccount } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import { BookSyncResolver } from '@/cloud/BookSyncResolver'
import type { ICloudSyncSettings } from '@/cloud/ICloudSyncSettings'
import { DeletedDataStorage } from '@/cloud/DeletedDataStorage'
import type { IFileVisitor } from '@/fileVisitor'
import type { IStorage } from '@/storage/IStorage'
import { requestStorageFullNotice } from '@/user/UserEventNames'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import { DataSynchronizer } from './DataSynchronizer'
import { OfficialSyncScheduler } from './OfficialSyncScheduler'
import { SyncChangeProcessor } from './SyncChangeProcessor'
import { SyncDataConvert } from './SyncDataConvert'
import { SyncSourceStore } from './SyncSourceStore'
import { createSyncFileStorage } from './createSyncFileStorage'
import type { AuthorizeHttpRequest, ReadAccessToken } from './sync-source/authorize-http'
import type { IFileStorage } from './sync-source'
import type { DriveSourceId, SyncSourceId } from './sync-source/types'
import type { ISyncTableRegistry } from './ISyncTableRegistry'
import { SyncTableRegistry } from './SyncTableRegistry'
import { createSyncTableDrivers } from './tables/createSyncTableDrivers'

export type CreateDataSynchronizerDeps = {
  events: IEventEmitter
  account: IAccount
  settings: ICloudSyncSettings
  canSync: (user: unknown) => boolean
  storage: IStorage
  apiClient: IApiClient
  fileVisitor: IFileVisitor
  globalWorker?: Pick<IGlobalWorker, 'computeFileHash'>
  httpClient?: IHttpClient
  apiBaseUrl?: string
  authorizeOfficial?: AuthorizeHttpRequest
  authorizeDrive?: (source: DriveSourceId) => AuthorizeHttpRequest
  webdav?: {
    baseUrl: string
    authorize: AuthorizeHttpRequest
  }
  source?: SyncSourceId
  files?: IFileStorage
  registry?: ISyncTableRegistry
  deletedDataStorage?: DeletedDataStorage
}

const missingAuthorize: AuthorizeHttpRequest = () => {
  throw new Error('Sync authorize callback is missing')
}

/** Stores the usage the server reported. The access token stays, so the listen stream is kept. */
const saveUsage = async (account: IAccount, currentFileLength: number) => {
  const user = await account.getUser()
  if (user) {
    await account.saveUser({ ...user, currentFileLength }, true)
  }
}

/** Account token for official storage. Concurrent requests share one refresh. */
export const createAccountTokenReader = (
  account: Pick<IAccount, 'getUser' | 'refreshUser'>,
): ReadAccessToken => {
  let refreshing: Promise<void> | undefined
  return async (forceRefresh) => {
    refreshing ??= account.refreshUser(forceRefresh).finally(() => {
      refreshing = undefined
    })
    await refreshing
    return (await account.getUser())?.accessToken ?? ''
  }
}

/**
 * Builds a synchronizer. Official and drive sources share metadata scheduling and differ only by file storage.
 * `synchronizer.files` is the storage of the current source and follows `switchSource`.
 */
export const createDataSynchronizer = (deps: CreateDataSynchronizerDeps) => {
  const deletedDataStorage =
    deps.deletedDataStorage ??
    new DeletedDataStorage({
      deletedItems: deps.storage.deletedItem,
      owner: deps.account,
    })
  const bookResolver = new BookSyncResolver(deps.storage, deps.account)
  const registry =
    deps.registry ??
    new SyncTableRegistry(
      createSyncTableDrivers({
        storage: deps.storage,
        bookResolver,
        getScope: () => deps.settings.bookSyncScope,
      }),
    )
  const sourceStore = new SyncSourceStore(deps.storage.kv)
  const officialCallbacks = {
    onStorageFull: () => requestStorageFullNotice(deps.events),
    onUsageChange: (currentFileLength: number) => {
      void saveUsage(deps.account, currentFileLength).catch(() => undefined)
    },
  }
  const createFiles = (source: SyncSourceId) => {
    if (deps.files && source === (deps.source ?? 'official')) {
      return deps.files
    }
    if (!deps.httpClient || !deps.apiBaseUrl) {
      throw new Error('Sync file storage dependencies are missing')
    }
    return createSyncFileStorage({
      source,
      httpClient: deps.httpClient,
      apiBaseUrl: deps.apiBaseUrl,
      authorizeOfficial: deps.authorizeOfficial ?? missingAuthorize,
      officialCallbacks,
      authorizeDrive: deps.authorizeDrive ?? (() => missingAuthorize),
      webdav: deps.webdav,
    })
  }
  const createProcessor = (files: IFileStorage) =>
    new SyncChangeProcessor({
      apiClient: deps.apiClient,
      files,
      settings: deps.settings,
      convert: new SyncDataConvert({
        files,
        fileVisitor: deps.fileVisitor,
        globalWorker: deps.globalWorker,
        storage: deps.storage,
        account: deps.account,
        bookResolver,
        getScope: () => deps.settings.bookSyncScope,
      }),
      bookResolver,
    })
  const files = deps.files ?? createFiles(deps.source ?? 'official')
  const processor = createProcessor(files)
  let synchronizer!: DataSynchronizer
  const scheduler = new OfficialSyncScheduler({
    apiClient: deps.apiClient,
    account: deps.account,
    run: async () => {
      if (synchronizer.isSyncStopped || synchronizer.isSyncHeld) {
        return
      }
      await synchronizer.synchronize()
    },
    isStopped: () => synchronizer.isSyncStopped,
    isSyncing: () => synchronizer.state === 'syncing',
    needsRetry: () => synchronizer.state === 'exception',
  })
  synchronizer = new DataSynchronizer({
    events: deps.events,
    account: deps.account,
    settings: deps.settings,
    canSync: deps.canSync,
    processor,
    files,
    scheduler,
    registry,
    deletedDataStorage,
    storage: deps.storage,
    bookResolver,
    sourceStore,
    initialSource: deps.source,
    createFiles,
    createProcessor,
  })
  return synchronizer
}

export const createOfficialDataSynchronizer = createDataSynchronizer
export type CreateOfficialDataSynchronizerDeps = CreateDataSynchronizerDeps
