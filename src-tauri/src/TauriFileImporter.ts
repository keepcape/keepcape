import { getExtension } from '@foxycape/core/kernal/common/path'
import { getUuid } from '@foxycape/core/kernal/common/uuid'
import { getHandleFileName } from '@/bookshelf/fileHandle'
import { FileImporter, type FileImportOptions, type PersistImportResult } from '@/bookshelf/import'
import type { FileHandle } from '@/fileVisitor'
import { BOOKS_CACHE_DIR } from '@/reader/remoteCachePath'

/** Desktop paths stay put unless the user asks for a private copy. */
export class TauriFileImporter extends FileImporter {
  protected override persistIfNeeded = async (
    source: FileHandle,
    options?: FileImportOptions,
  ): Promise<PersistImportResult> => {
    if (!options?.copyIntoApp || typeof source !== 'string') {
      return { handle: source, opfs: false }
    }
    const blob = await this.readImportedFile(source)
    const fileName =
      options.fileName ||
      (await this.fileVisitor.getFileName(source).catch(() => '')) ||
      getHandleFileName(source)
    const extension = getExtension(fileName) || ''
    const path = await this.fileVisitor.saveFile(blob, `${BOOKS_CACHE_DIR}/${getUuid(true)}${extension}`, {
      opfs: true,
    })
    if (!path) {
      throw new Error('Unable to copy the file into the app')
    }
    return { handle: path, opfs: true }
  }
}
