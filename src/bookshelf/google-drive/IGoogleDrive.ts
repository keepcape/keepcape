import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { BookshelfResourceLookup } from '@/reader/lookupBookshelfResource'
import type { GoogleDriveCallbackFile } from './googleDriveCallback'

export type GoogleDrivePickedFile = {
  id: string
  name: string
  size: number
}

export type GoogleDrivePickResult =
  | { ok: true; files: GoogleDrivePickedFile[]; unsupported: number }
  | {
      ok: false
      reason: 'need-login' | 'auth-failed' | 'missing-config' | 'picker-failed' | 'authorized'
    }

export type GoogleDriveMaterial = {
  simpleId: string
  handle: string
  fileName: string
  extension: string
  size: number
  customFileId: string
}

export interface IGoogleDrive {
  ensureAccessToken: () => Promise<GoogleDrivePickResult | string>
  pickBooks: () => Promise<GoogleDrivePickResult>
  describeFiles: (ids: string[]) => Promise<GoogleDriveCallbackFile[]>
  materialize: (file: GoogleDrivePickedFile) => Promise<GoogleDriveMaterial>
  download: (
    downloadUrl: string,
    cachePath: string,
    options: FileUrlParserOptions | undefined,
    progress: FileUrlParserOptions['fileDownloadingCallback'],
    expectedSize: number,
    lookup: BookshelfResourceLookup,
  ) => Promise<{ filePath: string; data?: Blob }>
}
