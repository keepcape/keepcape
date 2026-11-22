import { getExtension } from '@foxycape/core/kernal/common/path'
import { getUuid } from '@foxycape/core/kernal/common/uuid'
import type { FileHandle, IFileVisitor } from '@/fileVisitor'
import { supportOPFS } from '@/fileVisitor/browserSupport'
import { getHandleFileName, isFileSystemFileHandle } from '@/bookshelf/fileHandle'
import { WebFileImporter } from '@/bookshelf/import'
import type { FileImportOptions, PersistImportResult } from '@/bookshelf/import'
import { BOOKS_CACHE_DIR, placeInCache } from '@/reader/remoteCachePath'

/** One slice stays in memory. A 400MB book is never assembled into a single Blob. */
export const OPFS_IMPORT_CHUNK_BYTES = 8 * 1024 * 1024

const isBooksCachePath = (path: string) => {
  const normalized = path.replace(/\\/g, '/')
  return (
    normalized === BOOKS_CACHE_DIR ||
    normalized.startsWith(`${BOOKS_CACHE_DIR}/`) ||
    normalized.includes(`/${BOOKS_CACHE_DIR}/`)
  )
}

const opfsParts = (path: string) => path.trim().replace(/^\/+|\/+$/g, '').split('/').filter((part) => part)

const locateOpfsFile = async (path: string, create: boolean) => {
  const parts = opfsParts(path)
  if (parts.length === 0) {
    throw new Error('Unable to access the file')
  }
  let directory = await navigator.storage.getDirectory()
  for (let index = 0; index < parts.length - 1; index += 1) {
    directory = await directory.getDirectoryHandle(parts[index], { create })
  }
  const name = parts[parts.length - 1]
  const handle = await directory.getFileHandle(name, { create })
  return { directory, name, handle }
}

const discardWritable = async (writable: FileSystemWritableFileStream) => {
  const stream = writable as FileSystemWritableFileStream & { abort?: () => Promise<void> }
  if (typeof stream.abort === 'function') {
    await stream.abort().catch(() => undefined)
  }
}

/** Writes a file-backed Blob in slices. Each slice is released before the next read. */
export const streamBlobToOpfs = async (path: string, file: Blob, chunkBytes = OPFS_IMPORT_CHUNK_BYTES) => {
  if (!file.size || chunkBytes <= 0) {
    throw new Error('Unable to access the file')
  }
  const { directory, name, handle } = await locateOpfsFile(path, true)
  const writable = await handle.createWritable()
  try {
    let offset = 0
    while (offset < file.size) {
      const end = Math.min(offset + chunkBytes, file.size)
      const chunk = await file.slice(offset, end).arrayBuffer()
      await writable.write({ type: 'write', position: offset, data: chunk })
      offset = end
    }
    await writable.close()
  } catch (error) {
    await discardWritable(writable)
    await directory.removeEntry(name).catch(() => undefined)
    throw error
  }
}

const removeOpfsFile = async (path: string) => {
  const { directory, name } = await locateOpfsFile(path, false)
  await directory.removeEntry(name)
}

/**
 * Harmony keeps the web picker, then stores a private OPFS copy.
 * The picked handle does not stay readable after the app restarts.
 */
export class HarmonyFileImporter extends WebFileImporter {
  protected override persistIfNeeded = async (
    source: FileHandle,
    _options?: FileImportOptions,
  ): Promise<PersistImportResult> => {
    if (typeof source === 'string' && isBooksCachePath(source)) {
      return { handle: source, opfs: true }
    }
    if (!supportOPFS()) {
      throw new Error('Unable to access the file')
    }
    const file = await this.readImportedFile(source)
    const fileName =
      (source instanceof File ? source.name : '') ||
      (isFileSystemFileHandle(source) ? source.name : '') ||
      (await this.fileVisitor.getFileName(source).catch(() => '')) ||
      getHandleFileName(source)
    const extension = getExtension(fileName) || ''
    const cacheDir = (await this.fileVisitor.getCacheDirectory().catch(() => ''))?.trim() ?? ''
    const path = placeInCache(cacheDir, `${BOOKS_CACHE_DIR}/${getUuid(true)}${extension}`)
    try {
      await streamBlobToOpfs(path, file)
    } catch (error) {
      if (error instanceof Error && error.message === 'Unable to access the file') {
        throw error
      }
      throw new Error('Unable to access the file')
    }
    if (!(await this.fileVisitor.getFileLength(path))) {
      await removeOpfsFile(path).catch(() => undefined)
      throw new Error('Unable to access the file')
    }
    return { handle: path, opfs: true }
  }
}
