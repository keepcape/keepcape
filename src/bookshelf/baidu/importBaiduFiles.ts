import type { BaiduPickedFile } from './baidu'
import { BaiduAuthError, isBaiduUnauthorized } from './baiduAuth'
import type { INetdisk } from '@/netdisk/INetdisk'
import type { IBookshelfImport } from '../IBookshelfImport'

export type BaiduImportResult = {
  savedCount: number
  failed: number
  cancelled: boolean
  failure: 'auth' | 'download' | ''
  message: string
}

export const importBaiduFiles = async (
  baidu: INetdisk,
  files: BaiduPickedFile[],
  folderId: string | undefined,
  bookshelf: IBookshelfImport,
): Promise<BaiduImportResult> => {
  let message = ''
  const result = await bookshelf.runImportBatch(
    files,
    async (file) => {
      const materialized = await baidu.materialize?.({
        id: file.id,
        name: file.name,
        isFolder: false,
        size: file.size,
        modifiedAt: '',
        fsId: file.id,
      })
      if (!materialized) {
        throw new Error('Could not download from Baidu Netdisk')
      }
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
