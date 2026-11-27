import type { FileHandle } from '@/fileVisitor'
import { FileImporter } from '@/bookshelf/import'
import type { FileImportOptions, PersistImportResult } from '@/bookshelf/import'
import { getHandleFileName } from '@/bookshelf/fileHandle'
import { isCapacitorIos } from './iosLibraryCache'
import { copyFileNatively } from './nativeFileCopy'

const isContentUri = (path: string) => path.startsWith('content://')

const isFileUrl = (path: string) => path.startsWith('file://') || path.startsWith('/')

const contentAuthority = (path: string) => {
  const rest = path.slice('content://'.length)
  const slash = rest.indexOf('/')
  return slash >= 0 ? rest.slice(0, slash) : rest
}

const isOwnPackageContentUri = (path: string) => {
  if (!isContentUri(path)) {
    return false
  }
  return contentAuthority(path).includes('.fileprovider')
}

const nativePath = (path: string) => path.replace(/^file:\/\//i, '')

const isLibraryCachesPath = (path: string) => /\/Library\/Caches\//i.test(nativePath(path))

const isDocumentsBooksPath = (path: string) => /\/Documents\/books\//i.test(nativePath(path))

const isTmpOrInboxPath = (path: string) => {
  const normalized = nativePath(path)
  return /\/tmp\//i.test(normalized) || /\/Inbox\//i.test(normalized)
}

/**
 * iOS imports land in Documents/books. tmp, Inbox, Library/Caches, and other
 * files that are not already an app-owned copy are copied there once.
 * Android pickFiles already takePersistableUriPermission, so content:// stays
 * as-is unless the caller asks to copy that file into the app.
 */
export class NativeFileImporter extends FileImporter {
  protected override persistIfNeeded = async (
    source: FileHandle,
    options?: FileImportOptions,
  ): Promise<PersistImportResult> => {
    if (typeof source !== 'string') {
      return { handle: source, opfs: false }
    }
    if (options?.copyIntoApp && isContentUri(source) && !isOwnPackageContentUri(source)) {
      return this.copyContentUriIntoApp(source, options.fileName)
    }
    if (isContentUri(source) && !isOwnPackageContentUri(source)) {
      return { handle: source, opfs: false }
    }
    if (await this.isAppPrivatePath(source)) {
      return { handle: source, opfs: true }
    }
    if (isDocumentsBooksPath(source)) {
      return { handle: source, opfs: true }
    }
    if (this.shouldCopyToDocuments(source)) {
      return this.copyToDocuments(source, options)
    }
    return { handle: source, opfs: false }
  }

  private shouldCopyToDocuments = (source: string) => {
    if (isTmpOrInboxPath(source) || isLibraryCachesPath(source)) {
      return true
    }
    return isCapacitorIos() && isFileUrl(source) && !isDocumentsBooksPath(source)
  }

  private isAppPrivatePath = async (path: string) => {
    if (isOwnPackageContentUri(path)) {
      return true
    }
    if (path.includes('/cache/open-file-imports') || path.includes('/files/cache/')) {
      return true
    }
    const cache = await this.fileVisitor.getCacheDirectory().catch(() => '')
    if (!cache) {
      return false
    }
    const source = decodeURIComponent(path)
    const folder = decodeURIComponent(cache)
    const folderPath = folder.replace(/^file:\/\//i, '')
    return source.startsWith(folder) || source.includes(folderPath)
  }

  private resolveCopyName = async (source: string, preferredName?: string) =>
    preferredName ||
    (await this.fileVisitor.getFileName(source).catch(() => '')) ||
    getHandleFileName(source)

  private copyContentUriIntoApp = async (
    source: string,
    preferredName?: string,
  ): Promise<PersistImportResult> => {
    const path = await copyFileNatively(source, await this.resolveCopyName(source, preferredName))
    if (!path) {
      throw new Error('Unable to copy the file into the app')
    }
    return { handle: path, opfs: true }
  }

  private copyToDocuments = async (
    source: string,
    options?: FileImportOptions,
  ): Promise<PersistImportResult> => {
    const path = await copyFileNatively(source, await this.resolveCopyName(source, options?.fileName))
    if (!path) {
      return { handle: source, opfs: false }
    }
    if (isTmpOrInboxPath(source) || (isLibraryCachesPath(source) && !options?.copyIntoApp)) {
      await this.fileVisitor.deleteFile(source).catch(() => undefined)
    }
    return { handle: path, opfs: true }
  }
}
