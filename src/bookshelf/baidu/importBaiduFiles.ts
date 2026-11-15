import { useBookshelfStore } from '../useBookshelfStore'
import { materializeBaiduFile, type BaiduPickedFile } from './baidu'
import { BaiduAuthError, isBaiduUnauthorized } from './baiduAuth'

export type BaiduImportResult = {
  savedCount: number
  failed: number
  cancelled: boolean
  failure: 'auth' | 'download' | ''
  message: string
}

export const importBaiduFiles = async (
  files: BaiduPickedFile[],
  folderId?: string,
): Promise<BaiduImportResult> => {
  const bookshelf = useBookshelfStore()
  let message = ''
  const result = await bookshelf.runImportBatch(
    files,
    async (file) => {
      const materialized = await materializeBaiduFile(file)
      await bookshelf.saveImportedResource({
        simpleId: materialized.simpleId,
        folderId,
        from: 'baidu',
        customFileId: materialized.customFileId,
        handle: materialized.handle,
        fileName: materialized.fileName,
        extension: materialized.extension,
        size: materialized.size,
      })
    },
    (file) => file.name,
    (error) => {
      message = error instanceof Error ? error.message : ''
      return error instanceof BaiduAuthError || isBaiduUnauthorized(error) ? 'auth' : 'download'
    },
  )
  const failure = result.failure === 'auth' || result.failure === 'download' ? result.failure : ''
  return {
    savedCount: result.savedCount,
    failed: result.failed,
    cancelled: result.cancelled,
    failure,
    message,
  }
}
