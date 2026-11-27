import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { getHostContext, hasHostContext } from '@/hostContext'
import { getAppNotifier } from '@/notifier/getAppNotifier'

export const FILE_HANDLE_TABLE = 'file'
export const CACHE_FOLDER_KEY = 'fileVisitor.cacheFolder'

export type FileHandle = string | File | FileSystemFileHandle
export type DirectoryHandle = string | FileSystemDirectoryHandle

export type PrivateFileRoot = 'cache' | 'library'

export type SaveFileOptions = {
  /** Whether to save with OPFS when supported. Defaults to false. */
  opfs?: boolean
  /**
   * Private directory used when `opfs` is set.
   * `cache` is keepcape/cache. `library` is keepcape/books. Defaults to cache.
   */
  root?: PrivateFileRoot
  /**
   * Whether a random suffix may be appended. Avoids permission errors after
   * reinstalling and saving a file with the same name.
   */
  allowAppendRandomSuffix?: boolean
  /**
   * A user-initiated save that must not go into OPFS.
   * Images and other files pick their own directory inside each host.
   */
  externalStorage?: boolean
  /**
   * Ask the user where to store the file. Desktop hosts open a save dialog.
   * The web host ignores this and downloads.
   */
  chooseLocation?: boolean
}

export type FileVisitorOptions = {
  cacheFolder?: string
}

export interface IFileVisitor {
  /**
   * Whether a persistent local file system is available.
   * On web this is Origin Private File System (OPFS).
   */
  supportFileSystem: () => boolean

  /**
   * Pick files from the local file system.
   * @param supportFileExtensions Supported extensions (e.g. `.epub`, `.pdf`)
   * @param multiple Allow multiple selection
   */
  chooseFiles: (supportFileExtensions: string[], multiple?: boolean) => Promise<FileHandle[]>

  /**
   * Pick directories from the local file system.
   * @param multiple Allow multiple selection
   */
  chooseDirectories: (multiple?: boolean) => Promise<DirectoryHandle[]>

  /**
   * List files in a directory matching the given extensions.
   * @param directory Directory handle or OPFS path
   * @param extensions Lowercase extensions (e.g. `.epub`, `.pdf`)
   */
  getFiles: (directory: DirectoryHandle, extensions: string[]) => Promise<FileHandle[]>

  /**
   * List child directories.
   * @param directory Directory handle or OPFS path
   */
  getDirectories: (directory: DirectoryHandle) => Promise<DirectoryHandle[]>

  /**
   * Count files in a directory.
   * @param directory Directory handle or OPFS path
   * @param includeSubfolders Recurse into subdirectories
   * @param extensions Lowercase extensions (e.g. `.epub`, `.pdf`)
   */
  getFileCount: (
    directory: DirectoryHandle,
    includeSubfolders: boolean,
    extensions: string[],
    callback?: (currentDirectory: DirectoryHandle, currentCount: number) => Promise<void>,
  ) => Promise<number>

  /**
   * Read a file as a Blob.
   * A saved handle or OPFS file stays on disk. Other hosts may return a full copy.
   */
  readFile: (file: FileHandle) => Promise<Blob>

  /**
   * Read `fileLength` bytes starting at `offset`.
   * Native hosts use this for ranged reads without loading the whole file.
   */
  readFileChunk?: (file: string, offset: number, fileLength: number) => Promise<Uint8Array>

  /**
   * Get file size in bytes.
   */
  getFileLength: (file: FileHandle) => Promise<number>

  /**
   * Get directory size in bytes.
   */
  getDirectorySize: (path: DirectoryHandle) => Promise<number>

  /**
   * Check whether a file exists.
   */
  exists: (file: FileHandle) => Promise<boolean>

  /**
   * Get the file name (with extension).
   */
  getFileName: (file: FileHandle) => Promise<string>

  /**
   * Get the directory leaf name. Handles web `FileSystemDirectoryHandle`
   * and native string paths (`/` or `\`).
   */
  getDirectoryName: (directory: DirectoryHandle) => Promise<string>

  /**
   * Get the cache directory path.
   */
  getCacheDirectory: () => Promise<string>

  /**
   * Set the cache directory path.
   */
  setCacheDirectory: (folder: string) => Promise<void>

  /**
   * Create a directory. Returns the normalized path.
   */
  createDirectory: (folder: string) => Promise<string>

  /**
   * Delete a directory (recursive).
   */
  deleteDirectory: (folder: string) => Promise<void>

  /**
   * Check whether a directory contains files with the given extensions.
   */
  checkContainFiles: (directory: DirectoryHandle, extensions: string[]) => Promise<boolean>

  /**
   * Save a file (download, IndexedDB handle, or OPFS).
   */
  saveFile: (
    data: Blob | FileSystemFileHandle | string,
    fileName: string,
    options?: SaveFileOptions,
  ) => Promise<string>

  /**
   * Delete IndexedDB-stored file handles.
   */
  deleteFiles: (fileNames: string[]) => Promise<void>

  /**
   * Delete an OPFS file by relative path.
   */
  deleteFile: (filePath: string) => Promise<void>

  /**
   * Move a file. The destination directory is created when it is missing.
   */
  moveFile?: (from: string, to: string) => Promise<void>

  /**
   * Download a remote file into OPFS.
   * @returns Saved path and optional blob
   */
  downloadFile: (
    url: string,
    targetPath: string,
    options?: FileUrlParserOptions,
  ) => Promise<{ filePath: string; data?: Blob }>

  /**
   * Open the system share sheet for an image already in memory.
   * Call from a user gesture. The implementation must start the sheet
   * before its first await. Reject with AbortError when the user dismisses it.
   */
  share: (data: Blob, fileName: string) => Promise<void>

  /**
   * Write the image somewhere a later share() can open without further async work.
   * Hosts that can share a Blob directly omit this.
   */
  prepareShare?: (data: Blob, fileName: string) => Promise<void>

  /**
   * Open a previously saved file with the system viewer.
   * Omitted on the web, where a download does not yield a path the page can open.
   */
  showFile?: (url: string) => Promise<void>
}

const hostText = (key: string, fallback: string) =>
  hasHostContext() ? getHostContext().locale.getText(key, fallback) : fallback

/** One line: the image was saved, or it was not. */
export const notifyImageSaved = (saved: boolean) => {
  if (saved) {
    getAppNotifier().success(hostText('reader.fileSaved', 'Saved.'))
    return
  }
  getAppNotifier().error(hostText('reader.fileSaveFailed', 'Could not save.'))
}

/** One line when the browser starts a download and no path is available. */
export const notifyDownloadStarted = () => {
  getAppNotifier().success(hostText('reader.fileDownloadStarted', 'Download started.'))
}

export type SavedDocumentNotice = {
  /** When false, the toast keeps the path and omits the View button. */
  view?: boolean
}

/** Saved path, and a View button unless `notice.view` is false. */
export const notifySavedDocument = (openUrl: string, displayPath = openUrl, notice?: SavedDocumentNotice) => {
  if (!openUrl) {
    return
  }
  const showFile = hasHostContext() ? getHostContext().fileVisitor.showFile : undefined
  const includeView = notice?.view !== false
  if (!showFile && includeView) {
    notifyDownloadStarted()
    return
  }
  const saved = {
    detail: displayPath,
    placement: 'bottom' as const,
    duration: 8000,
  }
  if (!includeView || !showFile) {
    getAppNotifier().success(hostText('reader.fileSaved', 'Saved.'), saved)
    return
  }
  getAppNotifier().success(hostText('reader.fileSaved', 'Saved.'), {
    ...saved,
    action: {
      label: hostText('reader.annotationExportView', 'View'),
      onClick: () => {
        void showFile(openUrl).catch(() => {
          getAppNotifier().error(hostText('reader.fileOpenFailed', 'Could not open the file.'))
        })
      },
    },
  })
}
