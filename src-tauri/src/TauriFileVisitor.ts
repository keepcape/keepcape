import { appDataDir, sep } from '@tauri-apps/api/path'
import { listen } from '@tauri-apps/api/event'
import { open, save } from '@tauri-apps/plugin-dialog'
import { openPath, revealItemInDir } from '@tauri-apps/plugin-opener'
import { formatSaveFileName, getFileName } from '@foxycape/core/kernal/common/path'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { formatCatalogExtensions } from '@/mediaTypes/formatCatalog'
import {
  CACHE_FOLDER_KEY,
  isFileSystemFileHandle,
  isImageFileName,
  joinPath,
  parseDirectoryName,
  sanitizeFileName,
  toOsFilePath,
  getUniqueSavePath,
  type DirectoryHandle,
  type FileHandle,
  type FileVisitorOptions,
  type IFileVisitor,
  type SaveFileOptions,
} from '@/fileVisitor'
import { shareImageBlob } from '@/fileVisitor/shareImageBlob'
import { pullRemoteFile } from '@/fileVisitor/rangedDownload'
import { bindTrackedDownload } from '@/fileVisitor/trackDownload'
import { coverFileName, isCoverPath, isLibraryBookPath, placeInCache } from '@/lib/cachePath'
import type { IKVStorage } from '@/storage/IKVStorage'
import { SETTINGS_TABLE } from '@/settings/types'
import { ensureBookmark, grantBookmark, isAppSandboxed } from './scopedBookmarks'
import {
  containsFiles,
  countFiles,
  directorySize,
  fileExists,
  fileLength,
  userPictureDirectory,
  listDirectories,
  listFiles,
  makeDirectory,
  readFileBytes,
  readFileChunkBytes,
  removeDirectory,
  removeFile,
  renamePath,
  writeFileBytes,
} from './commands'

const createAbortError = () => {
  const error = new Error('The operation was aborted.')
  error.name = 'AbortError'
  return error
}

const toBlob = (data: ArrayBuffer | Uint8Array | Blob | null | undefined) => {
  if (data == null) {
    return new Blob()
  }
  if (data instanceof Blob) {
    return data
  }
  if (data instanceof ArrayBuffer) {
    return new Blob([data])
  }
  return new Blob([data as BlobPart])
}

const pickedPaths = (value: string | string[] | null) => {
  if (!value) {
    return []
  }
  return Array.isArray(value) ? value : [value]
}

const extensionNames = (extensions: string[]) =>
  extensions.map((extension) => (extension.startsWith('.') ? extension.substring(1) : extension))

export class TauriFileVisitor implements IFileVisitor {
  private separator = ''
  private countFilesCallbackMap = new Map<
    string,
    (currentDirectory: DirectoryHandle, currentCount: number) => Promise<void>
  >()

  constructor(
    private readonly httpClient: IHttpClient,
    private readonly storage: IKVStorage,
    private readonly options?: FileVisitorOptions,
  ) {}

  private bindDownload = (downloadOptions?: FileUrlParserOptions) =>
    bindTrackedDownload(this.options?.trackDownload, downloadOptions)

  supportFileSystem = () => true

  private pathSep = async () => {
    if (!this.separator) {
      this.separator = sep()
    }
    return this.separator
  }

  private place = async (path: string) => {
    if (isCoverPath(path)) {
      return this.placeCover(path)
    }
    if (isLibraryBookPath(path)) {
      return path.trim()
    }
    const cacheDir = (await this.getCacheDirectory())?.trim() ?? ''
    return placeInCache(cacheDir, path)
  }

  private libraryRoot = async () => {
    const separator = await this.pathSep()
    const base = await appDataDir()
    const root = base.endsWith('/') || base.endsWith('\\') ? base.slice(0, -1) : base
    const library = `${root}${separator}keepcape${separator}books${separator}`
    await makeDirectory(library)
    return library
  }

  private placeLibrary = async (path: string) => {
    const placed = placeInCache((await this.libraryRoot()).trim(), path)
    await ensureBookmark(placed)
    return placed
  }

  private coversRoot = async () => {
    const separator = await this.pathSep()
    const base = await appDataDir()
    const root = base.endsWith('/') || base.endsWith('\\') ? base.slice(0, -1) : base
    const covers = `${root}${separator}keepcape${separator}covers${separator}`
    await makeDirectory(covers)
    return covers
  }

  private placeCover = async (path: string) => {
    const placed = placeInCache((await this.coversRoot()).trim(), coverFileName(path))
    await ensureBookmark(placed)
    return placed
  }

  private allow = async (path: string) => {
    const placed = await this.place(path)
    await ensureBookmark(placed)
    return placed
  }

  moveFile = async (from: string, to: string) => {
    const source = await this.allow(from)
    const target = await this.allow(to)
    const parentIndex = Math.max(target.lastIndexOf('/'), target.lastIndexOf('\\'))
    if (parentIndex > 0) {
      await this.createDirectory(target.slice(0, parentIndex))
    }
    const renamed = await renamePath(source, target)
    if (!renamed) {
      throw new Error('Unable to move the file')
    }
  }

  async getFileCount(
    directory: DirectoryHandle,
    includeSubfolders: boolean,
    extensions: string[],
    callback?: (currentDirectory: DirectoryHandle, currentCount: number) => Promise<void>,
  ): Promise<number> {
    if (typeof directory !== 'string') {
      return 0
    }
    const root = await this.allow(directory)
    if (callback) {
      this.countFilesCallbackMap.set(root, callback)
    }
    const unlisten = callback
      ? await listen<{ root: string; directory: string; currentCount: number }>('counting-files', (event) => {
          const current = this.countFilesCallbackMap.get(event.payload.root)
          if (current) {
            void current(event.payload.directory, event.payload.currentCount)
          }
        })
      : undefined
    try {
      return await countFiles(root, includeSubfolders, extensions.join(','))
    } finally {
      unlisten?.()
      if (callback) {
        this.countFilesCallbackMap.delete(root)
      }
    }
  }

  async getFiles(directory: DirectoryHandle, extensions: string[]): Promise<FileHandle[]> {
    if (typeof directory !== 'string') {
      return []
    }
    return await listFiles(await this.allow(directory), extensions.join(','))
  }

  async getDirectories(directory: DirectoryHandle): Promise<DirectoryHandle[]> {
    if (typeof directory !== 'string') {
      return []
    }
    return await listDirectories(await this.allow(directory))
  }

  chooseFiles = async (supportFileExtensions: string[], multiple?: boolean): Promise<FileHandle[]> => {
    const extensions = extensionNames(supportFileExtensions ?? formatCatalogExtensions())
    const selected = (await open({
      multiple: !!multiple,
      filters: [{ name: 'Books', extensions }],
    })) as string | string[] | null
    const paths = pickedPaths(selected)
    for (const filePath of paths) {
      await grantBookmark(filePath)
    }
    return paths
  }

  chooseDirectories = async (multiple?: boolean): Promise<DirectoryHandle[]> => {
    const selected = (await open({
      directory: true,
      multiple: !!multiple,
    })) as string | string[] | null
    const paths = pickedPaths(selected)
    for (const directory of paths) {
      await grantBookmark(directory)
    }
    return paths
  }

  readFile = async (file: FileHandle): Promise<Blob> => {
    if (file instanceof File) {
      return file
    }
    if (typeof file === 'string') {
      const data = await readFileBytes(toOsFilePath(await this.allow(file)))
      return toBlob(data)
    }
    if (isFileSystemFileHandle(file)) {
      return await file.getFile()
    }
    return new Blob()
  }

  readFileChunk = async (file: string, offset: number, length: number): Promise<Uint8Array> => {
    if (length <= 0) {
      return new Uint8Array(0)
    }
    return await readFileChunkBytes(toOsFilePath(await this.allow(file)), offset, length)
  }

  getFileLength = async (file: FileHandle): Promise<number> => {
    if (file instanceof File) {
      return file.size
    }
    if (typeof file === 'string') {
      return await fileLength(toOsFilePath(await this.allow(file)))
    }
    return 0
  }

  exists = async (file: FileHandle): Promise<boolean> => {
    if (file instanceof File) {
      return true
    }
    if (typeof file === 'string') {
      return await fileExists(toOsFilePath(await this.allow(file)))
    }
    return false
  }

  getFileName = async (file: FileHandle): Promise<string> => {
    if (file instanceof File) {
      return getFileName(file.name)
    }
    if (isFileSystemFileHandle(file)) {
      return getFileName(file.name)
    }
    if (typeof file === 'string') {
      return getFileName(toOsFilePath(file))
    }
    return ''
  }

  async getDirectoryName(directory: DirectoryHandle): Promise<string> {
    return parseDirectoryName(directory)
  }

  checkContainFiles = async (directory: DirectoryHandle, extensions: string[]): Promise<boolean> => {
    if (typeof directory !== 'string') {
      return false
    }
    return await containsFiles(await this.allow(directory), extensions.join(','))
  }

  async getDirectorySize(path: DirectoryHandle): Promise<number> {
    if (typeof path !== 'string') {
      return 0
    }
    return await directorySize(await this.allow(path))
  }

  async getCacheDirectory(): Promise<string> {
    const folder = await this.storage.get<string>(SETTINGS_TABLE, CACHE_FOLDER_KEY)
    const separator = await this.pathSep()
    if (!isNullOrWhiteSpace(folder)) {
      return folder.endsWith('/') || folder.endsWith('\\') ? folder : folder + separator
    }
    const base = await appDataDir()
    const root = base.endsWith('/') || base.endsWith('\\') ? base.slice(0, -1) : base
    const cache = `${root}${separator}keepcape${separator}cache${separator}`
    await makeDirectory(cache)
    return cache
  }

  async setCacheDirectory(folder: string): Promise<void> {
    await grantBookmark(folder).catch(() => undefined)
    await this.storage.set(SETTINGS_TABLE, CACHE_FOLDER_KEY, folder)
  }

  async createDirectory(folder: string): Promise<string> {
    const filePath = await this.allow(folder)
    await makeDirectory(filePath)
    return filePath
  }

  async deleteDirectory(folder: string): Promise<void> {
    await removeDirectory(await this.allow(folder))
  }

  async deleteFiles(_fileNames: string[]): Promise<void> {}

  async deleteFile(filePath: string): Promise<void> {
    if (!filePath) {
      return
    }
    await removeFile(await this.allow(filePath))
  }

  async downloadFile(
    url: string,
    targetPath: string,
    options?: FileUrlParserOptions,
  ): Promise<{ filePath: string; data?: Blob }> {
    const headers: Record<string, string> = {}
    if (options?.authorizationKey && options?.authorizationValue) {
      headers[options.authorizationKey] = options.authorizationValue
    }
    const target = await this.allow(targetPath)
    const partPath = `${target}.part`
    await this.allow(partPath)
    if (typeof this.httpClient.getRange === 'function') {
      const tracked = this.bindDownload(options)
      try {
        if (tracked.options.abortController?.signal.aborted) {
          throw createAbortError()
        }
        const existingLength = await this.getFileLength(partPath).catch(() => 0)
        await pullRemoteFile({
          httpClient: this.httpClient,
          url,
          headers: Object.keys(headers).length ? headers : undefined,
          options: tracked.options,
          existingLength: Number(existingLength) || 0,
          writeAt: async (offset, bytes) => {
            await writeFileBytes(partPath, bytes, offset)
          },
          onFullBody: async (bytes) => {
            await removeFile(partPath).catch(() => undefined)
            await writeFileBytes(partPath, bytes)
          },
        })
        if (tracked.options.abortController?.signal.aborted) {
          throw createAbortError()
        }
        await removeFile(target).catch(() => undefined)
        const renamed = await renamePath(partPath, target)
        if (!renamed) {
          throw new Error('Unable to store the downloaded file')
        }
        return { filePath: target, data: await this.readFile(target) }
      } finally {
        tracked.stop()
      }
    }
    try {
      if (options?.abortController?.signal.aborted) {
        throw createAbortError()
      }
      const data = (await this.httpClient.get(url, {
        responseType: 'arraybuffer',
        timeout: 600000,
        contentLength: options?.fileSize,
        headers: Object.keys(headers).length ? headers : undefined,
        requireCORSProxy: options?.requireCORSProxy,
        downloadProgressCallback: options?.fileDownloadingCallback
          ? (contentLength, receivedLength, done) => {
              void options.fileDownloadingCallback?.(contentLength, receivedLength, done)
            }
          : undefined,
        abortController: options?.abortController,
      })) as ArrayBuffer
      if (options?.abortController?.signal.aborted) {
        throw createAbortError()
      }
      if (!(data instanceof ArrayBuffer) || data.byteLength === 0) {
        throw new Error('Incomplete download')
      }
      if (options?.fileSize && options.fileSize > 0 && data.byteLength !== options.fileSize) {
        throw new Error('Incomplete download')
      }
      await writeFileBytes(partPath, new Uint8Array(data))
      await removeFile(target).catch(() => undefined)
      const renamed = await renamePath(partPath, target)
      if (!renamed) {
        throw new Error('Unable to store the downloaded file')
      }
      return { filePath: target, data: new Blob([data]) }
    } catch (error) {
      await removeFile(partPath).catch(() => undefined)
      throw error
    }
  }

  private async toArrayBuffer(data: Blob | FileSystemFileHandle | ArrayBuffer) {
    if (data instanceof ArrayBuffer) {
      return data
    }
    if (data instanceof Blob) {
      return await data.arrayBuffer()
    }
    if (typeof FileSystemFileHandle !== 'undefined' && data instanceof FileSystemFileHandle) {
      return await (await data.getFile()).arrayBuffer()
    }
    return new ArrayBuffer(0)
  }

  async saveFile(
    data: Blob | FileSystemFileHandle | string,
    fileName: string,
    options?: SaveFileOptions,
  ): Promise<string> {
    const saveFileName = sanitizeFileName(formatSaveFileName(fileName, options?.allowAppendRandomSuffix))
    if (typeof data === 'string') {
      throw new Error('Unable to copy the file into the app')
    }
    if (options?.opfs) {
      if (isNullOrWhiteSpace(fileName)) {
        throw new Error('file name is empty')
      }
      const path =
        options.root === 'library'
          ? await this.placeLibrary(fileName)
          : options.root === 'covers'
            ? await this.placeCover(fileName)
            : await this.allow(fileName)
      await writeFileBytes(path, new Uint8Array(await this.toArrayBuffer(data)))
      return path
    }
    const bytes = new Uint8Array(await this.toArrayBuffer(data))
    if (options?.chooseLocation) {
      return this.saveChosenDocument(saveFileName, bytes)
    }
    if (isImageFileName(saveFileName)) {
      return this.saveVisibleImage(saveFileName, bytes)
    }
    return this.saveAppDocument(saveFileName, bytes)
  }

  private saveChosenDocument = async (fileName: string, bytes: Uint8Array) => {
    const target = await save({ defaultPath: fileName })
    if (!target) {
      return ''
    }
    if (await isAppSandboxed()) {
      await grantBookmark(target)
    }
    await writeFileBytes(target, bytes)
    return target
  }

  private saveVisibleImage = async (fileName: string, bytes: Uint8Array) => {
    if (await isAppSandboxed()) {
      const target = await save({ defaultPath: fileName })
      if (!target) {
        return ''
      }
      await grantBookmark(target)
      await writeFileBytes(target, bytes)
      return target
    }
    const pictures = (await userPictureDirectory()).trim()
    if (!pictures) {
      throw new Error('Could not save')
    }
    const separator = await this.pathSep()
    const folder = joinPath(pictures, 'Keepcape', separator)
    await makeDirectory(folder)
    const target = await getUniqueSavePath(folder, fileName, separator, fileExists)
    await writeFileBytes(target, bytes)
    return target
  }

  private saveAppDocument = async (fileName: string, bytes: Uint8Array) => {
    const separator = await this.pathSep()
    const root = (await appDataDir()).trim()
    if (!root) {
      throw new Error('Could not save')
    }
    const folder = joinPath(root, 'exports', separator)
    await makeDirectory(folder)
    const target = await getUniqueSavePath(folder, fileName, separator, fileExists)
    await writeFileBytes(target, bytes)
    return target
  }

  share = (data: Blob, fileName: string) => shareImageBlob(data, fileName)

  showFile = async (url: string) => {
    await openPath(url)
  }

  revealInFolder = async (path: string) => {
    await revealItemInDir(path)
  }
}
