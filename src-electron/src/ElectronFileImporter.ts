import { getExtension } from '@foxycape/core/kernal/common/path'
import { getUuid } from '@foxycape/core/kernal/common/uuid'
import type { FileHandle } from '@/fileVisitor'
import { FileImporter } from '@/bookshelf/import'
import type { FileImportOptions, PersistImportResult } from '@/bookshelf/import'
import { getHandleFileName } from '@/bookshelf/fileHandle'

/**
 * Desktop paths stay at the original location unless the user asks to keep a
 * private copy. Deleting a shelf item must not remove the user's file.
 */
export class ElectronFileImporter extends FileImporter {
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
    const path = await this.fileVisitor.saveFile(blob, `${getUuid(true)}${extension}`, {
      opfs: true,
      root: 'library',
    })
    if (!path) {
      throw new Error('Unable to copy the file into the app')
    }
    return { handle: path, opfs: true }
  }
}
