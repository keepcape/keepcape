import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'

/** One row an app may pack or store. The library does not parse payload. */
export type SyncRecord = {
  table: string
  key: string
  payload: unknown
  updatedAt: number
  deleted: boolean
  syncedAt?: number
}

/** Drive sources that `createDriveFileStorage` can open. WebDAV uses `createWebdavFileStorage`. */
export type DriveSourceId = 'google-drive' | 'one-drive' | 'dropbox' | 'baidu' | 'aliyun-drive'

/** Google Drive, OneDrive, Dropbox, Baidu, Aliyun Drive, or WebDAV. The caller supplies an authenticated HTTP client. */
export type FileStorageOptions = {
  httpClient: IHttpClient
  /** Folder path under the drive root. Defaults to keepcape. */
  root?: string
}
