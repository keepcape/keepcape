import { oneDriveAccount, type OneDriveAccountKind } from './catalog'
import type { OneDrivePickedFile } from './oneDrive'
import { OneDriveAuthError } from './oneDriveAuth'
import type { INetdisk } from '@/netdisk/INetdisk'
import type { IBookshelfImport } from '../IBookshelfImport'

export type OneDriveImportResult = {
  savedCount: number
  failed: number
  cancelled: boolean
  failure: 'auth' | 'download' | ''
}

const emptyImport = (): OneDriveImportResult => ({
  savedCount: 0,
  failed: 0,
  cancelled: false,
  failure: '',
})

export const importOneDriveFiles = async (
  oneDrive: INetdisk,
  kind: OneDriveAccountKind,
  files: OneDrivePickedFile[],
  folderId: string | undefined,
  bookshelf: IBookshelfImport,
): Promise<OneDriveImportResult> => {
  const account = oneDriveAccount(kind)
  if (!account.supported) {
    return emptyImport()
  }
  const result = await bookshelf.runImportBatch(
    files,
    async (file) => {
      const materialized = await oneDrive.materialize?.({
        id: file.id,
        name: file.name,
        isFolder: false,
        size: file.size,
        modifiedAt: '',
      })
      if (!materialized) {
        throw new Error('Could not download from OneDrive')
      }
      await bookshelf.saveImportedResource({
        simpleId: materialized.simpleId,
        folderId,
        from: account.shelfSource,
        customFileId: materialized.customFileId,
        handle: materialized.handle,
        fileName: materialized.fileName,
        extension: materialized.extension,
        size: materialized.size,
      })
    },
    (file) => file.name,
    (error) => (error instanceof OneDriveAuthError ? 'auth' : 'download'),
  )
  const failure = result.failure === 'auth' || result.failure === 'download' ? result.failure : ''
  return {
    savedCount: result.savedCount,
    failed: result.failed,
    cancelled: result.cancelled,
    failure,
  }
}
