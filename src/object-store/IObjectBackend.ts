import type { HttpClientOptions } from '@foxycape/core/kernal/network/IHttpClient'
import type { FileType, UploadResult } from '@/oss'
import type { ObjectBackendKind } from './types'

/**
 * Object store used by cloud sync: row JSON and binary files.
 * Official OSS and a future user netdisk implement the same surface.
 */
export type IObjectBackend = {
  readonly kind: ObjectBackendKind
  /**
   * Official JSON still goes through `/reader/synchronizer/*`.
   * Netdisk backends store row JSON as objects on the drive.
   */
  readonly storesRowJson: boolean

  putJson: (tableName: string, key: string, value: unknown) => Promise<void>
  getJson: (tableName: string, key: string) => Promise<unknown>
  deleteJson: (tableName: string, key: string) => Promise<void>

  uploadFile: (
    fileName: string,
    data: Blob,
    fileType: FileType,
    options?: HttpClientOptions,
    localId?: string,
  ) => Promise<UploadResult>

  exists: (key: string, timeout?: number) => Promise<unknown>

  /** Official OSS only. Removes book files and returns the updated quota. Ids are comma-separated. */
  revokeContent?: (remoteResourceIds: string) => Promise<UploadResult>
}
