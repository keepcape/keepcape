import { BrowserCapabilities } from '@foxycape/core/kernal'
import type { IKVStorage } from '@/storage/IKVStorage'
import { formatSaveFileName, getExtension, getFileName } from '@foxycape/core/kernal/common/path'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { supportOPFS } from './browserSupport'
import { parseDirectoryName } from './getDirectoryName'
import { pickFilesWithInput } from './pickFilesWithInput'
import {
  CACHE_FOLDER_KEY,
  FILE_HANDLE_TABLE,
  type DirectoryHandle,
  type FileHandle,
  type FileVisitorOptions,
  type IFileVisitor,
  type SaveFileOptions,
} from './IFileVisitor'
import type { IOPFSWorker } from './IOPFSWorker'
import { isFileSystemFileHandle } from './fileHandle'
import { sanitizeFileName } from './sanitizeFileName'
import { saveBlob } from './saveBlob'
import { shareImageBlob } from './shareImageBlob'
import { pullRemoteFile } from './rangedDownload'
import { bindTrackedDownload } from './trackDownload'
import { CACHE_ROOT_DIR, COVERS_ROOT_DIR, isCoverPath, isLibraryBookPath, LIBRARY_ROOT_DIR, placeInCache } from '@/lib/cachePath'

const SETTINGS_TABLE = 'settings'

const isDirectoryHandle = (directory: DirectoryHandle): directory is FileSystemDirectoryHandle =>
  typeof FileSystemDirectoryHandle !== 'undefined' && directory instanceof FileSystemDirectoryHandle

type FilePickerWindow = Window & {
  showOpenFilePicker: (options: unknown) => Promise<FileSystemFileHandle[]>
  showDirectoryPicker: (options: { mode: string }) => Promise<FileSystemDirectoryHandle>
}

const getFilePickerWindow = () => window as unknown as FilePickerWindow

export class WebFileVisitor implements IFileVisitor {
  private cacheFolder: string | undefined
  private readonly trackDownload: FileVisitorOptions['trackDownload']

  constructor(
    private readonly httpClient: IHttpClient,
    private readonly storage: IKVStorage,
    private readonly opfsWorker: IOPFSWorker,
    options?: FileVisitorOptions,
  ) {
    this.cacheFolder = options?.cacheFolder
    this.trackDownload = options?.trackDownload
  }

  protected bindDownload = (options?: FileUrlParserOptions) =>
    bindTrackedDownload(this.trackDownload, options)

  supportFileSystem = () => supportOPFS()

  private place = async (path: string) => {
    if (isLibraryBookPath(path) || isCoverPath(path)) {
      return path.trim()
    }
    const cacheDir = (await this.getCacheDirectory())?.trim() ?? ''
    return placeInCache(cacheDir, path)
  }

  private placeLibrary = async (path: string) => placeInCache(LIBRARY_ROOT_DIR, path)

  private placeCover = async (path: string) =>
    isCoverPath(path) ? path.trim() : placeInCache(COVERS_ROOT_DIR, path)

  moveFile = async (from: string, to: string) => {
    if (!supportOPFS()) {
      return
    }
    await this.opfsWorker.moveFile(await this.place(from), await this.place(to))
  }

  async getDirectorySize(path: DirectoryHandle): Promise<number> {
    if (typeof path === 'string') {
      if (!supportOPFS()) {
        return 0
      }
      return await this.opfsWorker.getDirectorySize(await this.place(path))
    }

    if (isDirectoryHandle(path)) {
      let total = 0
      for await (const [, handle] of path.entries()) {
        if (handle.kind === 'file') {
          const file = await (handle as FileSystemFileHandle).getFile()
          total += file.size
        } else if (handle.kind === 'directory') {
          total += await this.getDirectorySize(handle as FileSystemDirectoryHandle)
        }
      }
      return total
    }

    return 0
  }

  async getCacheDirectory(): Promise<string> {
    if (this.cacheFolder !== undefined) {
      return this.cacheFolder
    }
    const stored = await this.storage.get<string>(SETTINGS_TABLE, CACHE_FOLDER_KEY)
    this.cacheFolder = typeof stored === 'string' && stored.trim() ? stored : CACHE_ROOT_DIR
    return this.cacheFolder
  }

  async setCacheDirectory(folder: string): Promise<void> {
    this.cacheFolder = folder
    if (folder) {
      await this.storage.set(SETTINGS_TABLE, CACHE_FOLDER_KEY, folder)
      return
    }
    await this.storage.delete(SETTINGS_TABLE, CACHE_FOLDER_KEY)
  }

  async createDirectory(folder: string): Promise<string> {
    // OPFS directories are created on first write; return the given path as-is.
    if (!folder) {
      return ''
    }
    return folder
  }

  async deleteDirectory(folder: string): Promise<void> {
    if (!supportOPFS()) {
      return
    }
    await this.opfsWorker.deleteDirectory(await this.place(folder))
  }

  async checkContainFiles(directory: DirectoryHandle, extensions: string[]): Promise<boolean> {
    const normalizedExtensions = extensions?.map((ext) => ext.toLowerCase()) ?? []

    if (typeof directory === 'string') {
      if (!supportOPFS()) {
        return false
      }
      const files = await this.opfsWorker.listFiles(await this.place(directory))
      if (!files || files.length === 0) {
        return false
      }
      if (normalizedExtensions.length === 0) {
        return files.length > 0
      }
      return files.some((path) => {
        const ext = getExtension(path, true)
        return normalizedExtensions.includes(ext)
      })
    }

    if (isDirectoryHandle(directory)) {
      const stack: FileSystemDirectoryHandle[] = [directory]
      while (stack.length > 0) {
        const current = stack.pop()
        if (!current) {
          break
        }
        for await (const [name, handle] of current.entries()) {
          if (handle.kind === 'file') {
            if (normalizedExtensions.length === 0) {
              return true
            }
            const ext = getExtension(name, true)
            if (normalizedExtensions.includes(ext)) {
              return true
            }
          } else if (handle.kind === 'directory') {
            stack.push(handle as FileSystemDirectoryHandle)
          }
        }
      }
    }

    return false
  }

  async chooseFiles(supportFileExtensions: string[], multiple?: boolean): Promise<FileHandle[]> {
    if (BrowserCapabilities.supportShowOpenFilePicker()) {
      return await getFilePickerWindow().showOpenFilePicker(
        this.getWebFilePickerOpts(supportFileExtensions, multiple),
      )
    }
    return pickFilesWithInput({
      accept: supportFileExtensions.join(','),
      multiple: Boolean(multiple),
    })
  }

  async chooseDirectories(_multiple?: boolean): Promise<DirectoryHandle[]> {
    if (BrowserCapabilities.supportShowOpenFilePicker()) {
      const directory = await getFilePickerWindow().showDirectoryPicker({ mode: 'read' })
      return [directory]
    }
    return []
  }

  async getFiles(directory: DirectoryHandle, extensions: string[]): Promise<FileHandle[]> {
    if (!isDirectoryHandle(directory)) {
      return []
    }
    const files: FileHandle[] = []
    for await (const [name, handle] of directory.entries()) {
      if (handle.kind === 'file') {
        const extension = getExtension(name, true)
        if (extensions && extensions.includes(extension)) {
          files.push(handle as FileSystemFileHandle)
        }
      }
    }
    return files
  }

  async getDirectories(directory: DirectoryHandle): Promise<DirectoryHandle[]> {
    if (!isDirectoryHandle(directory)) {
      return []
    }
    const dirs: DirectoryHandle[] = []
    for await (const [, handle] of directory.entries()) {
      if (handle.kind === 'directory') {
        dirs.push(handle as FileSystemDirectoryHandle)
      }
    }
    return dirs
  }

  async getFileCount(
    directory: DirectoryHandle,
    includeSubfolders: boolean,
    extensions: string[],
    callback?: (currentDirectory: DirectoryHandle, currentCount: number) => Promise<void>,
  ) {
    const normalizedExtensions = extensions?.map((ext) => ext.toLowerCase()) ?? []
    let total = 0

    if (typeof directory === 'string') {
      if (!supportOPFS()) {
        return 0
      }
      const files = await this.opfsWorker.listFiles(await this.place(directory))
      if (!files || files.length === 0) {
        return 0
      }
      if (normalizedExtensions.length === 0) {
        total = files.length
      } else {
        for (const path of files) {
          const ext = getExtension(path, true)
          if (normalizedExtensions.includes(ext)) {
            total++
          }
        }
      }
      if (callback) {
        await callback(directory, total)
      }
      return total
    }

    if (isDirectoryHandle(directory)) {
      const subFolders: FileSystemDirectoryHandle[] = []
      let currentCount = 0
      for await (const [name, handle] of directory.entries()) {
        if (handle.kind === 'file') {
          const extension = getExtension(name, true)
          if (!normalizedExtensions.length || normalizedExtensions.includes(extension)) {
            currentCount++
          }
        } else if (handle.kind === 'directory' && includeSubfolders) {
          subFolders.push(handle as FileSystemDirectoryHandle)
        }
      }
      total += currentCount
      if (callback) {
        await callback(directory, currentCount)
      }
      for (const subFolder of subFolders) {
        total += await this.getFileCount(subFolder, includeSubfolders, extensions, callback)
      }
    }

    return total
  }

  async readFileChunk(file: string, offset: number, fileLength: number): Promise<Uint8Array> {
    if (!supportOPFS() || !file) {
      return new Uint8Array()
    }
    return this.opfsWorker.readFileChunk(await this.place(file), offset, fileLength)
  }

  async readFile(file: FileHandle): Promise<Blob> {
    if (file instanceof File) {
      return file
    }
    if (typeof file === 'string') {
      try {
        const data = await this.storage.get<FileSystemFileHandle>(FILE_HANDLE_TABLE, file)
        if (data) {
          return await data.getFile()
        }
        return await this.opfsWorker.readFile(await this.place(file))
      } catch {
        return new Blob()
      }
    }
    if (isFileSystemFileHandle(file)) {
      return await file.getFile()
    }
    return new Blob()
  }

  async getFileLength(file: FileHandle): Promise<number> {
    if (file instanceof File) {
      return file.size
    }
    if (typeof file === 'string') {
      const data = await this.storage.get<FileSystemFileHandle>(FILE_HANDLE_TABLE, file)
      if (data) {
        return (await data.getFile()).size
      }
      return await this.opfsWorker.getFileSize(await this.place(file))
    }
    if (isFileSystemFileHandle(file)) {
      return (await file.getFile()).size
    }
    return 0
  }

  async exists(file: FileHandle): Promise<boolean> {
    if (file instanceof File) {
      return true
    }
    if (typeof file === 'string') {
      const data = await this.storage.get(FILE_HANDLE_TABLE, file)
      if (data) {
        return true
      }
      return await this.opfsWorker.fileExists(await this.place(file))
    }
    if (isFileSystemFileHandle(file)) {
      return true
    }
    return false
  }

  async getFileName(file: FileHandle): Promise<string> {
    if (file instanceof File || isFileSystemFileHandle(file)) {
      return getFileName(file.name)
    }
    if (typeof file === 'string') {
      return getFileName(file)
    }
    return ''
  }

  async getDirectoryName(directory: DirectoryHandle): Promise<string> {
    return parseDirectoryName(directory)
  }

  async saveFile(
    data: Blob | FileSystemFileHandle | string,
    fileName: string,
    options?: SaveFileOptions,
  ): Promise<string> {
    const saveFileName = sanitizeFileName(formatSaveFileName(fileName, options?.allowAppendRandomSuffix))
    if (options?.opfs) {
      if (!supportOPFS()) {
        return ''
      }
      const raw =
        typeof data === 'string' ? await this.readFile(data) : data instanceof Blob ? data : await data.getFile()
      const buffer = await raw.arrayBuffer()
      const mimetype = raw.type
      const path =
        options.root === 'library'
          ? await this.placeLibrary(fileName)
          : options.root === 'covers'
            ? await this.placeCover(fileName)
            : await this.place(fileName)
      const result = await this.opfsWorker.saveFile(path, buffer, mimetype)
      return result.filePath
    }
    if (data instanceof Blob) {
      saveBlob(data, saveFileName)
    } else if (isFileSystemFileHandle(data)) {
      await this.storage.set(FILE_HANDLE_TABLE, fileName, data)
      return fileName
    }
    return fileName
  }

  async deleteFiles(fileNames: string[]): Promise<void> {
    for (const fileName of fileNames) {
      await this.storage.delete(FILE_HANDLE_TABLE, fileName)
    }
  }

  async deleteFile(filePath: string): Promise<void> {
    if (!filePath) {
      return
    }
    if (supportOPFS()) {
      await this.opfsWorker.deleteFile(await this.place(filePath))
    }
  }

  async downloadFile(
    url: string,
    targetPath: string,
    options?: FileUrlParserOptions,
  ): Promise<{ filePath: string; data?: Blob }> {
    if (!supportOPFS()) {
      return { filePath: url }
    }
    const headers: Record<string, string> = {}
    if (options?.authorizationKey && options?.authorizationValue) {
      headers[options.authorizationKey] = options.authorizationValue
    }
    const progress = options?.fileDownloadingCallback
    const target = await this.place(targetPath)
    const partPath = `${target}.part`
    if (typeof this.httpClient.getRange === 'function') {
      const tracked = this.bindDownload(options)
      try {
        if (tracked.options.abortController?.signal.aborted) {
          throw new DOMException('The operation was aborted.', 'AbortError')
        }
        const existingLength = await this.opfsWorker.getFileSize(partPath).catch(() => 0)
        const copy = (bytes: Uint8Array) =>
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
        await pullRemoteFile({
          httpClient: this.httpClient,
          url,
          headers: Object.keys(headers).length ? headers : undefined,
          options: tracked.options,
          existingLength,
          writeAt: async (offset, bytes) => {
            await this.opfsWorker.writeAt(partPath, offset, copy(bytes))
          },
          onFullBody: async (bytes) => {
            await this.opfsWorker.deleteFile(partPath).catch(() => undefined)
            await this.opfsWorker.saveFile(partPath, copy(bytes), '')
          },
        })
        if (tracked.options.abortController?.signal.aborted) {
          throw new DOMException('The operation was aborted.', 'AbortError')
        }
        const result = await this.opfsWorker.moveFile(partPath, target)
        const data = await this.opfsWorker.readFile(result.filePath)
        return { filePath: result.filePath, data }
      } finally {
        tracked.stop()
      }
    }
    try {
      if (options?.abortController?.signal.aborted) {
        throw new DOMException('The operation was aborted.', 'AbortError')
      }
      const data = (await this.httpClient.get(url, {
        responseType: 'blob',
        downloadProgressCallback: progress
          ? (contentLength, receivedLength, done) => {
              void progress(contentLength, receivedLength, done)
            }
          : undefined,
        headers: Object.keys(headers).length ? headers : undefined,
        requireCORSProxy: options?.requireCORSProxy,
        timeout: 600000,
        contentLength: options?.fileSize,
        abortController: options?.abortController,
      })) as Blob
      if (options?.abortController?.signal.aborted) {
        throw new DOMException('The operation was aborted.', 'AbortError')
      }
      const buffer = await data.arrayBuffer()
      if (!buffer.byteLength || (options?.fileSize && options.fileSize > 0 && buffer.byteLength !== options.fileSize)) {
        throw new Error('Incomplete download')
      }
      await this.opfsWorker.saveFile(partPath, buffer, data.type)
      const result = await this.opfsWorker.moveFile(partPath, target)
      return { filePath: result.filePath, data }
    } catch (error) {
      await this.opfsWorker.deleteFile(partPath).catch(() => undefined)
      throw error
    }
  }

  share = (data: Blob, fileName: string) => shareImageBlob(data, fileName)

  private getWebFilePickerOpts(supportFileExtensions: string[], multiple?: boolean) {
    return {
      types: [
        {
          description: 'Books',
          accept: {
            'books/*': supportFileExtensions,
          },
        },
      ],
      excludeAcceptAllOption: true,
      multiple: Boolean(multiple),
    }
  }
}
