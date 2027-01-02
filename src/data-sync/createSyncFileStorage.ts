import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { AuthorizeHttpRequest } from './sync-source/authorize-http'
import { createDriveFileStorage } from './sync-source/create-drive-file-storage'
import { createOfficialFileStorage } from './sync-source/create-official-file-storage'
import { createWebdavFileStorage } from './sync-source/create-webdav-file-storage'
import type { IFileStorage } from './sync-source/storage/IFileStorage'
import type { OfficialStorageCallbacks } from './sync-source/storage/official/client'
import type { DriveSourceId, SyncSourceId } from './sync-source/types'
import { defaultSyncRoot } from './syncPaths'

export type CreateSyncFileStorageDeps = {
  source: SyncSourceId
  httpClient: IHttpClient
  apiBaseUrl: string
  authorizeOfficial: AuthorizeHttpRequest
  officialCallbacks?: OfficialStorageCallbacks
  authorizeDrive: (source: DriveSourceId) => AuthorizeHttpRequest
  webdav?: {
    baseUrl: string
    authorize: AuthorizeHttpRequest
  }
  root?: string
}

const isDriveSource = (source: SyncSourceId): source is DriveSourceId =>
  source === 'google-drive' ||
  source === 'one-drive' ||
  source === 'dropbox' ||
  source === 'baidu' ||
  source === 'aliyun-drive'

/** Creates the file storage for one sync source. */
export const createSyncFileStorage = (deps: CreateSyncFileStorageDeps): IFileStorage => {
  const root = deps.root ?? defaultSyncRoot
  if (deps.source === 'official') {
    return createOfficialFileStorage(
      { ...deps.officialCallbacks, apiBaseUrl: deps.apiBaseUrl, root },
      deps.httpClient,
      deps.authorizeOfficial,
    )
  }
  if (deps.source === 'webdav') {
    if (!deps.webdav) {
      throw new Error('WebDAV storage options are missing')
    }
    return createWebdavFileStorage(
      { baseUrl: deps.webdav.baseUrl, root },
      deps.httpClient,
      deps.webdav.authorize,
    )
  }
  if (isDriveSource(deps.source)) {
    return createDriveFileStorage(deps.source, deps.httpClient, deps.authorizeDrive(deps.source), root)
  }
  throw new Error(`Unsupported sync source: ${deps.source}`)
}
