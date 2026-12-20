import { GoogleDriveAuthError } from './googleDriveAuth'
import type { GoogleDrivePickedFile, IGoogleDrive } from './IGoogleDrive'
import type { IBookshelfImport } from '../IBookshelfImport'

export type GoogleDriveImportResult = {
  savedCount: number
  failed: number
  cancelled: boolean
  failure: 'auth' | 'download' | ''
}

export const importGoogleDriveFiles = async (
  googleDrive: IGoogleDrive,
  files: GoogleDrivePickedFile[],
  folderId: string | undefined,
  bookshelf: IBookshelfImport,
): Promise<GoogleDriveImportResult> => {
  const result = await bookshelf.runImportBatch(
    files,
    async (file) => {
      const materialized = await googleDrive.materialize(file)
      await bookshelf.saveImportedResource({
        simpleId: materialized.simpleId,
        folderId,
        from: 'googledrive',
        customFileId: materialized.customFileId,
        handle: materialized.handle,
        fileName: materialized.fileName,
        extension: materialized.extension,
        size: materialized.size,
      })
    },
    (file) => file.name,
    (error) => (error instanceof GoogleDriveAuthError ? 'auth' : 'download'),
  )
  const failure = result.failure === 'auth' || result.failure === 'download' ? result.failure : ''
  return {
    savedCount: result.savedCount,
    failed: result.failed,
    cancelled: result.cancelled,
    failure,
  }
}
