import type { HttpClientOptions } from '@foxycape/core/kernal/network/IHttpClient'
import type { FileType, UploadResult } from './types'

export type IOssUploader = {
  upload: (
    fileName: string,
    data: Blob,
    fileType: FileType,
    options?: HttpClientOptions,
    localId?: string,
  ) => Promise<UploadResult>
  exists: (key: string, timeout?: number) => Promise<unknown>
  revokeContent: (remoteResourceIds: string, options?: HttpClientOptions) => Promise<UploadResult>
}
