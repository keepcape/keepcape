import type { DropboxPickedFile } from './dropbox'
import { DropboxAuthError, DropboxScopeError, isDropboxUnauthorized } from './dropboxAuth'
import type { INetdisk } from '@/netdisk/INetdisk'
import type { IBookshelfImport } from '../IBookshelfImport'

export const importDropboxFiles = async (
  dropbox: INetdisk,
  files: DropboxPickedFile[],
  folderId: string | undefined,
  bookshelf: IBookshelfImport,
) => {
  const result = await bookshelf.runImportBatch(
    files,
    async (file) => {
      const materialized = await dropbox.materialize?.({
        id: file.id,
        name: file.name,
        isFolder: false,
        size: file.size,
        modifiedAt: '',
      })
      if (!materialized) {
        throw new Error('Could not download from Dropbox')
      }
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
      return error instanceof DropboxAuthError || isDropboxUnauthorized(error) ? 'auth' : 'download'
    },
  )
  const failure =
    result.failure === 'auth' || result.failure === 'download' || result.failure === 'scope'
      ? result.failure
      : ''
  return {
    savedCount: result.savedCount,
    failed: result.failed,
    cancelled: result.cancelled,
    failure,
  }
}
