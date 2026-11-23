import { getExtension } from '@foxycape/core/kernal/common/path'
import { getUuid } from '@foxycape/core/kernal/common/uuid'
import type { FileHandle } from '@/fileVisitor'
import { getHandleFileName, isFileSystemFileHandle } from '@/bookshelf/fileHandle'
import { WebFileImporter } from '@/bookshelf/import'
import type { FileImportOptions, PersistImportResult } from '@/bookshelf/import'
import { BOOKS_CACHE_DIR } from '@/reader/remoteCachePath'

const isBooksCachePath = (path: string) => {
  const normalized = path.replace(/\\/g, '/')
  return (
    normalized === BOOKS_CACHE_DIR ||
    normalized.startsWith(`${BOOKS_CACHE_DIR}/`) ||
    normalized.includes(`/${BOOKS_CACHE_DIR}/`)
  )
}

/**
 * Harmony keeps the web picker, then stores a private copy under the app files directory.
 * The picked handle does not stay readable after the app restarts.
 * `opfs` marks that private copy so the shelf deletes it with the book.
 */
export class HarmonyFileImporter extends WebFileImporter {
  protected override persistIfNeeded = async (
    source: FileHandle,
    _options?: FileImportOptions,
  ): Promise<PersistImportResult> => {
    if (typeof source === 'string' && isBooksCachePath(source)) {
      return { handle: source, opfs: true }
    }
    const file = await this.readImportedFile(source)
    const fileName =
      (source instanceof File ? source.name : '') ||
      (isFileSystemFileHandle(source) ? source.name : '') ||
      (await this.fileVisitor.getFileName(source).catch(() => '')) ||
      getHandleFileName(source)
    const extension = getExtension(fileName) || ''
    const relative = `${BOOKS_CACHE_DIR}/${getUuid(true)}${extension}`
    let saved = ''
    try {
      saved = await this.fileVisitor.saveFile(file, relative, { opfs: true })
    } catch (error) {
      if (saved) {
        await this.fileVisitor.deleteFile(saved).catch(() => undefined)
      }
      if (error instanceof Error && error.message === 'Unable to access the file') {
        throw error
      }
      throw new Error('Unable to access the file')
    }
    if (!saved || (await this.fileVisitor.getFileLength(saved)) !== file.size) {
      if (saved) {
        await this.fileVisitor.deleteFile(saved).catch(() => undefined)
      }
      throw new Error('Unable to access the file')
    }
    return { handle: saved, opfs: true }
  }
}
