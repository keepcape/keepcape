import { useBookshelfStore } from '../useBookshelfStore'
import { oneDriveAccount, type OneDriveAccountKind } from './catalog'
import { materializeOneDriveFile, type OneDrivePickedFile } from './oneDrive'
import { OneDriveAuthError } from './oneDriveAuth'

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
  kind: OneDriveAccountKind,
  files: OneDrivePickedFile[],
  folderId?: string,
): Promise<OneDriveImportResult> => {
  const account = oneDriveAccount(kind)
  if (!account.supported) {
    return emptyImport()
  }
  const bookshelf = useBookshelfStore()
  const result = await bookshelf.runImportBatch(
    files,
    async (file) => {
      const materialized = await materializeOneDriveFile(kind, file)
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
