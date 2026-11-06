import type { FileHandle } from '@/fileVisitor'
import { FileImporter } from '@/bookshelf/import'
import type { FileImportOptions, PersistImportResult } from '@/bookshelf/import'
import { getHandleFileName } from '@/bookshelf/fileHandle'
import { iosApplicationContainerPrefix } from './iosContainerPath'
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

const isTmpOrInboxPath = (path: string) => {
  const normalized = nativePath(path)
  return /\/tmp\//i.test(normalized) || /\/Inbox\//i.test(normalized)
}

const isInsideIosAppContainer = (path: string) => {
  const normalized = path.startsWith('file:') ? path : `file://${path}`
  return Boolean(iosApplicationContainerPrefix(normalized))
}

/**
 * iOS books stay in the Library/Caches copy. tmp, Inbox, and files outside the
 * app container are copied there once. Android pickFiles already
 * takePersistableUriPermission, so content:// stays as-is unless the caller
 * asks to copy that file into the app.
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
    if (isLibraryCachesPath(source)) {
      return { handle: source, opfs: true }
    }
    if (this.shouldCopyToLibraryCaches(source)) {
      return this.copyToLibraryCaches(source)
    }
    return { handle: source, opfs: false }
  }

  private shouldCopyToLibraryCaches = (source: string) => {
    if (isTmpOrInboxPath(source)) {
      return true
    }
    return isCapacitorIos() && isFileUrl(source) && !isInsideIosAppContainer(source)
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

  private copyToLibraryCaches = async (source: string): Promise<PersistImportResult> => {
    const path = await copyFileNatively(source, await this.resolveCopyName(source))
    if (!path) {
      return { handle: source, opfs: false }
    }
    if (isTmpOrInboxPath(source)) {
      await this.fileVisitor.deleteFile(source).catch(() => undefined)
    }
    return { handle: path, opfs: true }
  }
}
