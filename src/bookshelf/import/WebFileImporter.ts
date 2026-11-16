import { getExtension } from '@foxycape/core/kernal/common/path'
import { BOOKS_CACHE_DIR } from '@/reader/remoteCachePath'
import { getUuid } from '@foxycape/core/kernal/common/uuid'
import type { FileHandle } from '@/fileVisitor'
import { supportFilePicker, supportOPFS } from '@/fileVisitor/browserSupport'
import { getHandleFileName, isFileSystemFileHandle } from '../fileHandle'
import { FileImporter } from './FileImporter'
import type { FileImportOptions, PersistImportResult } from './IFileImporter'

const isBooksCachePath = (path: string) => {
  const normalized = path.replace(/\\/g, '/')
  return normalized === BOOKS_CACHE_DIR || normalized.startsWith(`${BOOKS_CACHE_DIR}/`) || normalized.includes(`/${BOOKS_CACHE_DIR}/`)
}

/**
 * Keep a File System Access handle when the picker is available.
 * Copy into OPFS only when the browser cannot persist a handle.
 */
export class WebFileImporter extends FileImporter {
  protected override persistIfNeeded = async (
    source: FileHandle,
    _options?: FileImportOptions,
  ): Promise<PersistImportResult> => {
    if (typeof source === 'string' && isBooksCachePath(source)) {
      return { handle: source, opfs: true }
    }
    if (supportFilePicker() && isFileSystemFileHandle(source)) {
      return { handle: source, opfs: false }
    }
    if (supportFilePicker()) {
      return { handle: source, opfs: false }
    }
    if (!supportOPFS()) {
      return { handle: source, opfs: false }
    }
    const blob = source instanceof File ? source : await this.readImportedFile(source)
    const fileName =
      (source instanceof File ? source.name : '') ||
      (isFileSystemFileHandle(source) ? source.name : '') ||
      (await this.fileVisitor.getFileName(source).catch(() => '')) ||
      getHandleFileName(source)
    const extension = getExtension(fileName) || ''
    const path = await this.fileVisitor.saveFile(blob, `${BOOKS_CACHE_DIR}/${getUuid(true)}${extension}`, { opfs: true })
    if (!path) {
      return { handle: source, opfs: false }
    }
    return { handle: path, opfs: true }
  }
}
