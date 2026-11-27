import { formatSaveFileName, getFileName } from '@foxycape/core/kernal/common/path'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import {
  CACHE_FOLDER_KEY,
  parseDirectoryName,
  sanitizeFileName,
  type DirectoryHandle,
  type FileHandle,
  type IFileVisitor,
  type SaveFileOptions,
} from '@/fileVisitor'
import type { IKVStorage } from '@/storage/IKVStorage'
import { SETTINGS_TABLE } from '@/settings/types'
import { resourceExtensions } from '@/bookshelf/bookExtensions'
import { toOsFilePath } from '@/bookshelf/fileHandle'
import { ApiBridgeKeys } from './ApiBridgeKeys'
import { enqueueOpenExternalFile } from './openExternalFile'
import { shareImageBlob } from '@/fileVisitor/shareImageBlob'
import { pullRemoteFile } from '@/fileVisitor/rangedDownload'
import { bindRemoteDownload } from '@/reader/remoteDownloadSession'
import { isLibraryBookPath, placeInCache } from '@/reader/remoteCachePath'

const BOOKMARK_TABLE = 'mas-bookmarks'
const FOLDER_BOOKMARK_TABLE = 'mas-bookmarks-folders'

const createAbortError = () => {
  const error = new Error('The operation was aborted.')
  error.name = 'AbortError'
  return error
}

const isFileSystemFileHandle = (file: FileHandle): file is FileSystemFileHandle =>
  typeof FileSystemFileHandle !== 'undefined' && file instanceof FileSystemFileHandle

const toUint8Array = (data: ArrayBuffer | Uint8Array | null | undefined): Uint8Array => {
  if (data == null) {
    return new Uint8Array(0)
  }
  if (data instanceof Uint8Array) {
    return new Uint8Array(data)
  }
  return new Uint8Array(data)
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

export class ElectronFileVisitor implements IFileVisitor {
  private localApi: Electron.IpcRenderer
  private countFilesCallbackMap = new Map<
    string,
    (currentDirectory: DirectoryHandle, currentCount: number) => Promise<void>
  >()

  constructor(
    private readonly httpClient: IHttpClient,
    private readonly storage: IKVStorage,
  ) {
    this.localApi = window.localApi
    this.localApi.on('requestOpenFile', (_e: unknown, argv: { fileHandle?: string; extension?: string }) => {
      if (!argv?.fileHandle) {
        return
      }
      enqueueOpenExternalFile({ fileHandle: argv.fileHandle, extension: argv.extension })
    })
    try {
      const resourceUrl = new URL(window.location.href).searchParams.get('resourceUrl')
      if (resourceUrl) {
        enqueueOpenExternalFile({ fileHandle: resourceUrl })
      }
    } catch {
      // ignore
    }
    this.localApi.on('countingFiles', async (_e: unknown, argv: any) => {
      const root = argv.root
      const callback = this.countFilesCallbackMap.get(root)
      if (callback) {
        await callback(argv.directory, argv.currentCount)
      }
    })
  }

  supportFileSystem = () => true

  private place = async (path: string) => {
    if (isLibraryBookPath(path)) {
      return path.trim()
    }
    const cacheDir = (await this.getCacheDirectory())?.trim() ?? ''
    return placeInCache(cacheDir, path)
  }

  private libraryDirectory: Promise<string> | undefined

  private libraryRoot = async () => {
    if (!this.libraryDirectory) {
      this.libraryDirectory = this.localApi.invoke(ApiBridgeKeys.GetLibraryDirectoryKey)
    }
    const folder = await this.libraryDirectory
    return typeof folder === 'string' ? folder : ''
  }

  private placeLibrary = async (path: string) => placeInCache((await this.libraryRoot()).trim(), path)

  moveFile = async (from: string, to: string) => {
    const source = await this.place(from)
    const target = await this.place(to)
    const parentIndex = Math.max(target.lastIndexOf('/'), target.lastIndexOf('\\'))
    if (parentIndex > 0) {
      await this.createDirectory(target.slice(0, parentIndex))
    }
    const bookmark = await this.getBookmark(source)
    const renamed = await this.localApi.invoke(ApiBridgeKeys.RenameKey, {
      from: source,
      to: target,
      bookmark,
    })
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
    let totalCount = 0
    if (typeof directory === 'string') {
      if (callback) {
        this.countFilesCallbackMap.set(directory, callback)
      }
      totalCount = await this.localApi.invoke(
        ApiBridgeKeys.GetFileCountKey,
        await this.place(directory),
        includeSubfolders,
        extensions.join(','),
      )
      if (callback) {
        this.countFilesCallbackMap.delete(directory)
      }
    }
    return totalCount
  }

  async getFiles(directory: DirectoryHandle, extensions: string[]): Promise<FileHandle[]> {
    if (typeof directory === 'string') {
      return await this.localApi.invoke(
        ApiBridgeKeys.GetFilesKey,
        await this.place(directory),
        extensions.join(','),
      )
    }
    return []
  }

  async getDirectories(directory: DirectoryHandle): Promise<DirectoryHandle[]> {
    if (typeof directory === 'string') {
      return await this.localApi.invoke(ApiBridgeKeys.GetDirectoriesKey, await this.place(directory))
    }
    return []
  }

  chooseFiles = async (supportFileExtensions: string[], multiple?: boolean): Promise<FileHandle[]> => {
    const properties = ['openFile']
    if (multiple) {
      properties.push('multiSelections')
    }
    const extensions = supportFileExtensions ?? resourceExtensions()
    const currentExtensions = extensions.map((x) => (x.startsWith('.') ? x.substring(1) : x))
    const options = {
      properties,
      filters: [{ name: 'Books', extensions: currentExtensions }],
      securityScopedBookmarks: true,
    }
    const { canceled, filePaths, bookmarks } = await this.localApi.invoke(ApiBridgeKeys.OpenFileKey, options)
    if (canceled) {
      return []
    }
    if (bookmarks && bookmarks.length > 0) {
      for (let i = 0; i < bookmarks.length; i++) {
        await this.storage.set(BOOKMARK_TABLE, filePaths[i], bookmarks[i])
      }
    }
    return filePaths
  }

  chooseDirectories = async (multiple?: boolean): Promise<DirectoryHandle[]> => {
    const properties = ['openDirectory']
    if (multiple) {
      properties.push('multiSelections')
    }
    const currentExtensions = resourceExtensions().map((x) => (x.startsWith('.') ? x.substring(1) : x))
    const options = {
      properties,
      filters: [{ name: 'books', extensions: currentExtensions }],
      securityScopedBookmarks: true,
    }
    const { canceled, filePaths, bookmarks } = await this.localApi.invoke(
      ApiBridgeKeys.OpenDirectoryKey,
      options,
    )
    if (canceled) {
      return []
    }
    if (bookmarks && bookmarks.length > 0) {
      for (let i = 0; i < bookmarks.length; i++) {
        await this.storage.set(FOLDER_BOOKMARK_TABLE, filePaths[i], bookmarks[i])
      }
    }
    return filePaths
  }

  readFile = async (file: FileHandle): Promise<Blob> => {
    if (file instanceof File) {
      return file
    }
    if (typeof file === 'string') {
      const filePath = toOsFilePath(await this.place(file))
      const bookmark = await this.getBookmark(filePath)
      const data = await this.localApi.invoke(ApiBridgeKeys.ReadFileKey, {
        filePath,
        bookmark,
      })
      return toBlob(data)
    }
    if (isFileSystemFileHandle(file)) {
      return await file.getFile()
    }
    return new Blob()
  }

  readFileChunk = async (file: string, offset: number, fileLength: number): Promise<Uint8Array> => {
    if (fileLength <= 0) {
      return new Uint8Array(0)
    }
    const filePath = toOsFilePath(await this.place(file))
    const bookmark = await this.getBookmark(filePath)
    const data = await this.localApi.invoke(ApiBridgeKeys.ReadFileChunkKey, {
      filePath,
      bookmark,
      offset,
      fileLength,
    })
    return toUint8Array(data)
  }

  getFileLength = async (file: FileHandle): Promise<number> => {
    if (file instanceof File) {
      return file.size
    }
    if (typeof file === 'string') {
      const filePath = toOsFilePath(await this.place(file))
      const bookmark = await this.getBookmark(filePath)
      return await this.localApi.invoke(ApiBridgeKeys.GetFileLengthKey, { filePath, bookmark })
    }
    return 0
  }

  exists = async (file: FileHandle): Promise<boolean> => {
    if (file instanceof File) {
      return true
    }
    if (typeof file === 'string') {
      const filePath = toOsFilePath(await this.place(file))
      const bookmark = await this.getBookmark(filePath)
      return await this.localApi.invoke(ApiBridgeKeys.ExistsFileKey, { filePath, bookmark })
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

  private getBookmark = async (file: string) => {
    const bookmark = await this.storage.get<string>(BOOKMARK_TABLE, file)
    if (bookmark) {
      return bookmark
    }
    const folders = await this.storage.getAll<string>(FOLDER_BOOKMARK_TABLE)
    for (const [key, value] of folders.entries()) {
      if (file.startsWith(key)) {
        return value
      }
    }
    return null
  }

  checkContainFiles = async (directory: DirectoryHandle, extensions: string[]): Promise<boolean> => {
    if (typeof directory === 'string') {
      return await this.localApi.invoke(
        ApiBridgeKeys.CheckContainFilesKey,
        await this.place(directory),
        extensions.join(','),
      )
    }
    return false
  }

  async getDirectorySize(path: DirectoryHandle): Promise<number> {
    if (typeof path === 'string') {
      const filePath = await this.place(path)
      const bookmark = await this.getBookmark(filePath)
      return await this.localApi.invoke(ApiBridgeKeys.GetDirectorySizeKey, { filePath, bookmark })
    }
    return 0
  }

  async getCacheDirectory(): Promise<string> {
    const folder = await this.storage.get<string>(SETTINGS_TABLE, CACHE_FOLDER_KEY)
    if (!isNullOrWhiteSpace(folder)) {
      return folder + (await this.pathSep())
    }
    return await this.localApi.invoke(ApiBridgeKeys.GetCacheDirectoryKey)
  }

  async setCacheDirectory(folder: string): Promise<void> {
    await this.storage.set(SETTINGS_TABLE, CACHE_FOLDER_KEY, folder)
  }

  async createDirectory(folder: string): Promise<string> {
    if (typeof folder === 'string') {
      const filePath = await this.place(folder)
      const bookmark = await this.getBookmark(filePath)
      await this.localApi.invoke(ApiBridgeKeys.GetMkDirKey, { filePath, bookmark })
      return filePath
    }
    return ''
  }

  async deleteDirectory(folder: string): Promise<void> {
    if (typeof folder === 'string') {
      const filePath = await this.place(folder)
      const bookmark = await this.getBookmark(filePath)
      await this.localApi.invoke(ApiBridgeKeys.GetRmDirKey, { filePath, bookmark })
    }
  }

  async deleteFiles(_fileNames: string[]): Promise<void> {}

  async deleteFile(filePath: string): Promise<void> {
    if (!filePath) {
      return
    }
    const placed = await this.place(filePath)
    const bookmark = await this.getBookmark(placed)
    await this.localApi.invoke(ApiBridgeKeys.DeleteFileKey, { filePath: placed, bookmark })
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
    const target = await this.place(targetPath)
    const partPath = `${target}.part`
    if (typeof this.httpClient.getRange === 'function') {
      const tracked = bindRemoteDownload(options)
      try {
        if (tracked.options.abortController?.signal.aborted) {
          throw createAbortError()
        }
        const existingLength = await this.getFileLength(partPath).catch(() => 0)
        const bookmark = await this.getBookmark(target)
        const copy = (bytes: Uint8Array) =>
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
        await pullRemoteFile({
          httpClient: this.httpClient,
          url,
          headers: Object.keys(headers).length ? headers : undefined,
          options: tracked.options,
          existingLength: Number(existingLength) || 0,
          writeAt: async (offset, bytes) => {
            await this.localApi.invoke(ApiBridgeKeys.SaveFileKey, {
              filePath: partPath,
              bookmark,
              data: copy(bytes),
              position: offset,
            })
          },
          onFullBody: async (bytes) => {
            await this.localApi.invoke(ApiBridgeKeys.DeleteFileKey, { filePath: partPath, bookmark }).catch(() => undefined)
            await this.localApi.invoke(ApiBridgeKeys.SaveFileKey, {
              filePath: partPath,
              bookmark,
              data: copy(bytes),
            })
          },
        })
        if (tracked.options.abortController?.signal.aborted) {
          throw createAbortError()
        }
        await this.localApi.invoke(ApiBridgeKeys.DeleteFileKey, { filePath: target, bookmark }).catch(() => undefined)
        const renamed = await this.localApi.invoke(ApiBridgeKeys.RenameKey, {
          from: partPath,
          to: target,
          bookmark,
        })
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
      const bookmark = await this.getBookmark(target)
      await this.localApi.invoke(ApiBridgeKeys.SaveFileKey, { filePath: partPath, bookmark, data })
      await this.localApi.invoke(ApiBridgeKeys.DeleteFileKey, { filePath: target, bookmark }).catch(() => undefined)
      const renamed = await this.localApi.invoke(ApiBridgeKeys.RenameKey, {
        from: partPath,
        to: target,
        bookmark,
      })
      if (!renamed) {
        throw new Error('Unable to store the downloaded file')
      }
      return { filePath: target, data: new Blob([data]) }
    } catch (error) {
      const bookmark = await this.getBookmark(partPath).catch(() => undefined)
      await this.localApi.invoke(ApiBridgeKeys.DeleteFileKey, { filePath: partPath, bookmark }).catch(() => undefined)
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
      const path = options.root === 'library' ? await this.placeLibrary(fileName) : await this.place(fileName)
      const bookmark = await this.getBookmark(path)
      await this.localApi.invoke(ApiBridgeKeys.SaveFileKey, {
        filePath: path,
        bookmark,
        data: await this.toArrayBuffer(data),
      })
      return path
    }
    const savedPath = await this.localApi.invoke(ApiBridgeKeys.SaveExternalFileKey, {
      fileName: saveFileName,
      data: await this.toArrayBuffer(data),
      chooseLocation: options?.chooseLocation === true,
    })
    return typeof savedPath === 'string' ? savedPath : ''
  }

  share = (data: Blob, fileName: string) => shareImageBlob(data, fileName)

  showFile = async (url: string) => {
    await this.localApi.invoke(ApiBridgeKeys.OpenPathKey, url)
  }

  private async pathSep() {
    return await this.localApi.invoke(ApiBridgeKeys.PathSepKey)
  }
}
