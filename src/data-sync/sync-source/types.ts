import type { DriveRequest } from './request'

/** One row an app may pack or store. The library does not parse payload. */
export type SyncRecord = {
  table: string
  key: string
  payload: unknown
  updatedAt: number
  deleted: boolean
  syncedAt?: number
}

/** Google Drive, OneDrive, Dropbox, or WebDAV. The caller supplies an authenticated request. */
export type FileStorageOptions = {
  request: DriveRequest
  /** Folder path under the drive root. Defaults to keepcape. */
  root?: string
}
