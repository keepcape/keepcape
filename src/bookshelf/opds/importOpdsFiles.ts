import type { OpdsPickedBook } from './opds'
import type { INetdisk } from '@/netdisk/INetdisk'
import type { IBookshelfImport } from '../IBookshelfImport'

export type OpdsImportResult = {
  savedCount: number
  failed: number
  cancelled: boolean
  failure: 'download' | ''
}

export const importOpdsBooks = async (
  opds: INetdisk,
  books: OpdsPickedBook[],
  folderId: string | undefined,
  bookshelf: IBookshelfImport,
): Promise<OpdsImportResult> => {
  const result = await bookshelf.runImportBatch(
    books,
    async (book) => {
      const materialized = await opds.materialize?.({
        id: book.id,
        name: book.title,
        isFolder: false,
        size: 0,
        modifiedAt: '',
        downloadUrl: book.downloadUrl,
        extension: book.extension,
      })
      if (!materialized) {
        throw new Error('Could not download this book')
      }
      await bookshelf.saveImportedResource({
        simpleId: materialized.simpleId,
        folderId,
        from: 'opds',
        customFileId: materialized.customFileId,
        handle: materialized.handle,
        fileName: materialized.fileName,
        extension: materialized.extension,
        size: materialized.size,
      })
    },
    (book) => book.title,
    () => 'download',
  )
  const failure = result.failure === 'download' ? 'download' : ''
  return {
    savedCount: result.savedCount,
    failed: result.failed,
    cancelled: result.cancelled,
    failure,
  }
}
