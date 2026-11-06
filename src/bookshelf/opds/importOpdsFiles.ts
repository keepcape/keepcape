import { useBookshelfStore } from '../useBookshelfStore'
import { materializeOpdsBook, type OpdsPickedBook } from './opds'

export type OpdsImportResult = {
  savedCount: number
  failed: number
  cancelled: boolean
  failure: 'download' | ''
}

export const importOpdsBooks = async (
  books: OpdsPickedBook[],
  folderId?: string,
): Promise<OpdsImportResult> => {
  const bookshelf = useBookshelfStore()
  const result = await bookshelf.runImportBatch(
    books,
    async (book) => {
      const materialized = await materializeOpdsBook(book)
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
