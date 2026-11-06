import { useBookshelfStore } from '../useBookshelfStore'
import { materializeDropboxFile, type DropboxPickedFile } from './dropbox'
import { DropboxAuthError, DropboxScopeError } from './dropboxAuth'

export type DropboxImportResult = {
  savedCount: number
  failed: number
  cancelled: boolean
  failure: 'auth' | 'scope' | 'download' | ''
}

export const importDropboxFiles = async (
  files: DropboxPickedFile[],
  folderId?: string,
): Promise<DropboxImportResult> => {
  const bookshelf = useBookshelfStore()
  const result = await bookshelf.runImportBatch(
    files,
    async (file) => {
      const materialized = await materializeDropboxFile(file)
      await bookshelf.saveImportedResource({
        simpleId: materialized.simpleId,
        folderId,
        from: 'dropbox',
        customFileId: materialized.customFileId,
        handle: materialized.handle,
        fileName: materialized.fileName,
        extension: materialized.extension,
        size: materialized.size,
      })
    },
    (file) => file.name,
    (error) => {
      if (error instanceof DropboxScopeError) {
        return 'scope'
      }
      return error instanceof DropboxAuthError ? 'auth' : 'download'
    },
  )
  const failure =
    result.failure === 'auth' || result.failure === 'scope' || result.failure === 'download'
      ? result.failure
      : ''
  return {
    savedCount: result.savedCount,
    failed: result.failed,
    cancelled: result.cancelled,
    failure,
  }
}
