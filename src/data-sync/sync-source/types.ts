import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'

/** One synced row. Official, drive, and WebDAV share this envelope. */
export type SyncRecord = {
  tableName: string
  key: string
  payload?: unknown
  updatedAt: number
  deleted: boolean
}

/** Drive sources that `createDriveFileStorage` can open. WebDAV uses `createWebdavFileStorage`. */
export type DriveSourceId = 'google-drive' | 'one-drive' | 'dropbox' | 'baidu' | 'aliyun-drive'

/** Official storage, a drive, or WebDAV. Metadata scheduling stays on the official server. */
export type SyncSourceId = 'official' | DriveSourceId | 'webdav'

/** Google Drive, OneDrive, Dropbox, Baidu, Aliyun Drive, or WebDAV. The caller supplies an authenticated HTTP client. */
export type FileStorageOptions = {
  httpClient: IHttpClient
  /** Folder path under the drive root. Defaults to keepcape. */
  root?: string
}
