import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { Share } from '@capacitor/share'
import { FileTransfer } from '@capacitor/file-transfer'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Media, type MediaSaveOptions } from '@capacitor-community/media'
import { FilePicker } from '@capawesome/capacitor-file-picker'
import { convertArrayBufferToBase64 } from '@foxycape/core/kernal/common/buffer'
import {
  formatSaveFileName,
  getExtension,
  getFileName,
  getFileNameWithoutExtension,
} from '@foxycape/core/kernal/common/path'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { KeepcapeCapacitor } from 'keepcape-plugin'
import { isContentUri, isFileSystemFileHandle } from '@/fileVisitor/fileHandle'
import { parseDirectoryName } from '@/fileVisitor/getDirectoryName'
import {
  type DirectoryHandle,
  type FileHandle,
  type FileVisitorOptions,
  type IFileVisitor,
  type SaveFileOptions,
} from '@/fileVisitor/IFileVisitor'
import { sanitizeFileName } from '@/fileVisitor/sanitizeFileName'
import { isImageFileName, numberedFileName } from '@/fileVisitor/visibleSave'
import { nextCacheSegment, toStableCacheRelativePath } from '@/fileVisitor/stableCachePath'
import { pullRemoteFile } from '@/fileVisitor/rangedDownload'
import { bindTrackedDownload } from '@/fileVisitor/trackDownload'
import { CACHE_ROOT_DIR, COVERS_ROOT_DIR, coverFileName, isCoverPath, LIBRARY_ROOT_DIR } from '@/lib/cachePath'
import { copyFileNatively } from './nativeFileCopy'
import { FileChunkManagerHelper } from './file-chunk-manager/file-chunk.manager.helper'
import { decodePercentEncodedFileName, decodePercentEncodedFileUrlIfNeeded, toFileChunkPath } from './fileNames'
import { iosApplicationContainerPrefix, rebaseIosContainerPath } from './iosContainerPath'

const BOOK_MIME_TYPES = [
  'application/epub+zip',
  'application/x-epub+zip',
  'application/pdf',
  'application/x-mobipocket-ebook',
  'application/x-mobi8-ebook',
  'application/vnd.amazon.mobi8-ebook',
  'application/vnd.amazon.ebook',
  'application/x-azw3',
  'application/azw3',
  'application/fb2+xml',
  'text/xml',
  'application/x-fictionbook+xml',
  'application/fb2',
  'text/plain',
]

const matchesAllowedExtension = (name: string, allowed: Iterable<string>) => {
  const ext = getExtension(name, true)
  if (!ext) {
    return false
  }
  const normalized = ext.startsWith('.') ? ext : `.${ext}`
  for (const item of allowed) {
    const value = item.toLowerCase()
    if (value === ext || value === normalized || value === ext.replace(/^\./, '')) {
      return true
    }
  }
  return false
}

type ListedCacheEntry = {
  name: string
  uri: string
  type: 'file' | 'directory'
  size: number
}

const shareWasCancelled = (error: unknown) => {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return true
  }
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
        ? error.message
        : ''
  return /cancel/i.test(message)
}

export class NativeFileVisitor implements IFileVisitor {
  constructor(
    private readonly httpClient: IHttpClient,
    private readonly options?: FileVisitorOptions,
  ) {}

  private bindDownload = (downloadOptions?: FileUrlParserOptions) =>
    bindTrackedDownload(this.options?.trackDownload, downloadOptions)

  private readonly segmentSize = 2 * 1024 * 1024
  private cacheFolder: string | undefined
  private containerPrefix: string | undefined
  private stagedShare: { data: Blob; uri: string } | undefined
  private prepareToken = 0

  supportFileSystem = () => true

  private isAndroid = () => Capacitor.getPlatform() === 'android'

  private normalizeNativePath = (path: string) => decodePercentEncodedFileUrlIfNeeded(path)

  private currentContainerPrefix = async () => {
    if (this.containerPrefix !== undefined) {
      return this.containerPrefix
    }
    const fromDataDirectory = await Filesystem.getUri({
      path: '.',
      directory: Directory.Data,
    })
      .then((uri) => iosApplicationContainerPrefix(decodePercentEncodedFileUrlIfNeeded(uri.uri ?? '')))
      .catch(() => '')
    if (fromDataDirectory) {
      this.containerPrefix = fromDataDirectory
      return fromDataDirectory
    }
    const cacheUri = await this.getNativePath('cache').catch(() => '')
    this.containerPrefix = iosApplicationContainerPrefix(decodePercentEncodedFileUrlIfNeeded(cacheUri))
    return this.containerPrefix
  }

  private resolveNativePath = async (path: string) => {
    const normalized = this.normalizeNativePath(path)
    if (isCoverPath(normalized) && !normalized.includes('://') && !normalized.startsWith('/')) {
      return this.getNativePath('covers', coverFileName(normalized))
    }
    if (Capacitor.getPlatform() !== 'ios' || !iosApplicationContainerPrefix(normalized)) {
      return normalized
    }
    const prefix = await this.currentContainerPrefix()
    return rebaseIosContainerPath(normalized, prefix)
  }

  /** Relative download names are stored under keepcape/cache. Absolute paths stay put. */
  private resolveCacheDownloadPath = async (path: string) => {
    const normalized = this.normalizeNativePath(path).trim()
    if (!normalized || normalized.includes('://') || normalized.startsWith('/')) {
      return this.resolveNativePath(path)
    }
    const relative = toStableCacheRelativePath(normalized)
    if (!relative) {
      throw new Error('Unable to access the file')
    }
    return this.getNativePath('cache', relative)
  }

  private toChunkPath = (path: string) => toFileChunkPath(path, Capacitor.getPlatform())

  /**
   * Absolute `file://` / `content://` / `/...` paths stay on the native filesystem.
   * A relative OPFS key is either a stable cache path or `null` when it must not be touched (`..`).
   */
  private cacheRelativePath = (path: string): string | null | undefined => {
    const normalized = this.normalizeNativePath(path).trim()
    if (!normalized || normalized.includes('://') || normalized.startsWith('/')) {
      return undefined
    }
    if (isCoverPath(normalized)) {
      return undefined
    }
    return toStableCacheRelativePath(normalized) ?? null
  }

  private listCacheDirectory = async (dirUri: string): Promise<ListedCacheEntry[] | undefined> => {
    try {
      const result = await Filesystem.readdir({ path: dirUri })
      return (result.files ?? []).flatMap((entry) => {
        const name = entry.name ? decodePercentEncodedFileName(entry.name) : ''
        const uri = entry.uri ? this.normalizeNativePath(entry.uri) : ''
        if (!name || !uri) {
          return []
        }
        return [
          {
            name,
            uri,
            type: entry.type === 'directory' ? 'directory' : 'file',
            size: entry.size > 0 ? entry.size : 0,
          },
        ]
      })
    } catch {
      return undefined
    }
  }

  /** Walk the cache root by directory listing. A missing segment is a miss — never `stat`. */
  private locateCacheEntry = async (path: string): Promise<ListedCacheEntry | undefined> => {
    const relative = this.cacheRelativePath(path)
    if (!relative) {
      return undefined
    }
    const segments = relative.split('/')
    let directory = await this.getCacheDirectory()
    for (let index = 0; index < segments.length; index += 1) {
      const found = nextCacheSegment(await this.listCacheDirectory(directory), segments[index], index === segments.length - 1)
      if (!found) {
        return undefined
      }
      if (index === segments.length - 1) {
        return found
      }
      directory = found.uri
    }
    return undefined
  }

  private resolveListedDirectory = async (directory: string): Promise<string | undefined> => {
    const relative = this.cacheRelativePath(directory)
    if (relative === null) {
      return undefined
    }
    if (typeof relative === 'string') {
      const located = await this.locateCacheEntry(directory)
      if (!located || located.type !== 'directory') {
        return undefined
      }
      return located.uri
    }
    return this.resolveNativePath(directory)
  }

  private sumListedDirectory = async (dirUri: string): Promise<number> => {
    const entries = await this.listCacheDirectory(dirUri)
    if (!entries) {
      return 0
    }
    let total = 0
    for (const entry of entries) {
      if (entry.type === 'file') {
        total += entry.size
        continue
      }
      total += await this.sumListedDirectory(entry.uri)
    }
    return total
  }

  chooseFiles = async (supportFileExtensions: string[], multiple?: boolean): Promise<FileHandle[]> => {
    const limit = multiple === false ? 1 : 0
    const result = this.isAndroid()
      ? await KeepcapeCapacitor.pickFiles({
          types: BOOK_MIME_TYPES,
          limit,
        })
      : await FilePicker.pickFiles({
          types: BOOK_MIME_TYPES,
          limit,
        })
    if (!result?.files) {
      return []
    }
    const allowed = supportFileExtensions.map((ext) => ext.toLowerCase())
    return result.files
      .filter((item) => !isNullOrWhiteSpace(item.path))
      .filter((item) => {
        if (this.isAndroid() || allowed.length === 0) {
          return true
        }
        return (
          matchesAllowedExtension(item.name ?? '', allowed) ||
          matchesAllowedExtension(item.path as string, allowed)
        )
      })
      .map((item) => this.normalizeNativePath(item.path as string))
  }

  chooseDirectories = async (_multiple?: boolean): Promise<DirectoryHandle[]> => {
    const result = await FilePicker.pickDirectory()
    if (result?.path) {
      return [this.normalizeNativePath(result.path)]
    }
    return []
  }

  getFiles = async (directory: DirectoryHandle, extensions: string[]): Promise<FileHandle[]> => {
    if (typeof directory !== 'string') {
      return []
    }
    const dirPath = await this.resolveListedDirectory(directory)
    if (!dirPath) {
      return []
    }
    const result = await Filesystem.readdir({ path: dirPath })
    const allowed = extensions.map((ext) => ext.toLowerCase())
    return (result.files ?? [])
      .filter((item) => item.type === 'file' && !isNullOrWhiteSpace(item.uri))
      .filter((item) => {
        if (allowed.length === 0) {
          return true
        }
        if (matchesAllowedExtension(item.name ?? '', allowed)) {
          return true
        }
        if (matchesAllowedExtension(item.uri, allowed)) {
          return true
        }
        return this.isAndroid() && !getExtension(item.name ?? '', true)
      })
      .map((item) => this.normalizeNativePath(item.uri))
  }

  getDirectories = async (directory: DirectoryHandle): Promise<DirectoryHandle[]> => {
    if (typeof directory !== 'string') {
      return []
    }
    const dirPath = await this.resolveListedDirectory(directory)
    if (!dirPath) {
      return []
    }
    const result = await Filesystem.readdir({ path: dirPath })
    return (result.files ?? [])
      .filter((item) => item.type === 'directory' && !isNullOrWhiteSpace(item.uri))
      .map((item) => this.normalizeNativePath(item.uri))
  }

  getFileCount = async (
    directory: DirectoryHandle,
    includeSubfolders: boolean,
    extensions: string[],
    callback?: (currentDirectory: DirectoryHandle, currentCount: number) => Promise<void>,
  ) => {
    if (typeof directory !== 'string') {
      return 0
    }
    const root = await this.resolveListedDirectory(directory)
    if (!root) {
      return 0
    }
    const allowed = extensions.map((ext) => ext.toLowerCase())
    let count = 0
    const stack = [root]
    while (stack.length > 0) {
      const dirPath = stack.pop()!
      const result = await Filesystem.readdir({ path: dirPath })
      for (const entry of result.files ?? []) {
        if (entry.type === 'file') {
          const keep =
            allowed.length === 0 ||
            matchesAllowedExtension(entry.name ?? '', allowed) ||
            matchesAllowedExtension(entry.uri ?? '', allowed) ||
            (this.isAndroid() && !getExtension(entry.name ?? '', true))
          if (keep) {
            count += 1
          }
        } else if (includeSubfolders && entry.type === 'directory' && entry.uri) {
          stack.push(this.normalizeNativePath(entry.uri))
        }
      }
      await callback?.(dirPath, count)
    }
    return count
  }

  readFile = async (file: FileHandle): Promise<Blob> => {
    if (typeof file === 'string') {
      const fileLength = await this.getFileLength(file)
      if (fileLength > 0) {
        const buffer = await this.readFileChunk(file, 0, fileLength)
        return buffer.byteLength ? new Blob([buffer as BlobPart]) : new Blob()
      }
      if (isContentUri(file)) {
        const buffer = await this.readUntilEnd(file)
        return buffer.byteLength ? new Blob([buffer as BlobPart]) : new Blob()
      }
      return new Blob()
    }
    if (file instanceof File) {
      return file
    }
    if (isFileSystemFileHandle(file)) {
      return file.getFile()
    }
    return new Blob()
  }

  readFileChunk = async (file: string, offset: number, fileLength: number): Promise<Uint8Array> => {
    if (fileLength <= 0) {
      return new Uint8Array(0)
    }
    const relative = this.cacheRelativePath(file)
    let source = file
    if (relative === null) {
      return new Uint8Array(0)
    }
    if (typeof relative === 'string') {
      const located = await this.locateCacheEntry(file)
      if (!located || located.type !== 'file') {
        return new Uint8Array(0)
      }
      source = located.uri
    }
    const path = this.toChunkPath(await this.resolveNativePath(source))
    const buffer = new Uint8Array(fileLength)
    let written = 0
    let lengthToRead = Math.min(fileLength, 8 * 1024 * 1024)
    const manager = await FileChunkManagerHelper.getFileChunkManager()
    while (written < fileLength) {
      const chunk = await manager.readFileChunk({
        path,
        offset: offset + written,
        length: lengthToRead,
      })
      if (!chunk?.length) {
        break
      }
      const take = Math.min(chunk.length, fileLength - written)
      buffer.set(chunk.subarray(0, take), written)
      written += take
      lengthToRead = Math.min(fileLength - written, 8 * 1024 * 1024)
    }
    return written < fileLength ? buffer.subarray(0, written) : buffer
  }

  private readUntilEnd = async (file: string): Promise<Uint8Array> => {
    const path = this.toChunkPath(await this.resolveNativePath(file))
    const chunks: Uint8Array[] = []
    let offset = 0
    const chunkSize = 8 * 1024 * 1024
    const manager = await FileChunkManagerHelper.getFileChunkManager()
    while (true) {
      const chunk = await manager.readFileChunk({ path, offset, length: chunkSize })
      if (!chunk?.length) {
        break
      }
      chunks.push(chunk)
      offset += chunk.length
      if (chunk.length < chunkSize) {
        break
      }
    }
    if (chunks.length === 0) {
      return new Uint8Array()
    }
    if (chunks.length === 1) {
      return chunks[0]
    }
    const buffer = new Uint8Array(offset)
    let written = 0
    for (const chunk of chunks) {
      buffer.set(chunk, written)
      written += chunk.length
    }
    return buffer
  }

  getFileLength = async (path: FileHandle): Promise<number> => {
    if (typeof path === 'string') {
      const relative = this.cacheRelativePath(path)
      if (relative === null) {
        return 0
      }
      if (typeof relative === 'string') {
        const located = await this.locateCacheEntry(path)
        return located?.type === 'file' && located.size > 0 ? located.size : 0
      }
      const normalized = await this.resolveNativePath(path)
      if (isContentUri(normalized)) {
        const nativeSize = await KeepcapeCapacitor.statUri({ url: normalized }).catch(() => ({
          size: 0,
          name: '',
        }))
        if (nativeSize.size > 0) {
          return nativeSize.size
        }
      }
      const result = await Filesystem.stat({ path: normalized }).catch(() => ({ size: 0 }))
      return result.size > 0 ? result.size : 0
    }
    if (path instanceof File) {
      return path.size
    }
    if (isFileSystemFileHandle(path)) {
      return (await path.getFile()).size
    }
    return 0
  }

  getDirectorySize = async (path: DirectoryHandle): Promise<number> => {
    if (typeof path !== 'string') {
      return 0
    }
    const relative = this.cacheRelativePath(path)
    if (relative === null) {
      return 0
    }
    if (typeof relative === 'string') {
      const located = await this.locateCacheEntry(path)
      if (!located) {
        return 0
      }
      if (located.type === 'file') {
        return located.size
      }
      return this.sumListedDirectory(located.uri)
    }
    const normalizedPath = await this.resolveNativePath(path)
    const statResult = await Filesystem.stat({ path: normalizedPath }).catch(() => null)
    if (!statResult) {
      return 0
    }
    if (statResult.type === 'file') {
      return statResult.size
    }
    const result = await Filesystem.readdir({ path: normalizedPath })
    let total = 0
    for (const entry of result.files ?? []) {
      total += await this.getDirectorySize(this.normalizeNativePath(entry.uri))
    }
    return total
  }

  exists = async (file: FileHandle) => (await this.getFileLength(file)) > 0

  getFileName = async (path: FileHandle): Promise<string> => {
    if (path instanceof File) {
      return decodePercentEncodedFileName(path.name)
    }
    if (isFileSystemFileHandle(path)) {
      return decodePercentEncodedFileName(getFileName(path.name))
    }
    if (typeof path === 'string') {
      const relative = this.cacheRelativePath(path)
      if (relative === null) {
        return ''
      }
      if (typeof relative === 'string') {
        const located = await this.locateCacheEntry(path)
        const fromList = located?.name ? decodePercentEncodedFileName(located.name) : ''
        return fromList || decodePercentEncodedFileName(getFileName(relative))
      }
      const normalized = await this.resolveNativePath(path)
      if (isContentUri(normalized)) {
        const native = await KeepcapeCapacitor.statUri({ url: normalized }).catch(() => ({
          size: 0,
          name: '',
        }))
        const fromNative = native.name ? decodePercentEncodedFileName(native.name) : ''
        if (fromNative && fromNative !== 'unknown' && getExtension(fromNative, true)) {
          return fromNative
        }
        if (fromNative && fromNative !== 'unknown') {
          return fromNative
        }
      }
      const result = await Filesystem.stat({ path: normalized }).catch(() => null)
      const fromStat = result?.name ? decodePercentEncodedFileName(result.name) : ''
      if (fromStat && getExtension(fromStat, true)) {
        return fromStat
      }
      return fromStat || decodePercentEncodedFileName(getFileName(path))
    }
    return ''
  }

  getDirectoryName = async (directory: DirectoryHandle) => parseDirectoryName(directory)

  getCacheDirectory = async () => {
    if (this.cacheFolder !== undefined) {
      return this.cacheFolder
    }
    this.cacheFolder = await this.getNativePath('cache')
    return this.cacheFolder
  }

  setCacheDirectory = async (folder: string) => {
    this.cacheFolder = folder
  }

  createDirectory = async (folder: string) => {
    try {
      await Filesystem.mkdir({
        path: folder,
        directory: Directory.Data,
        recursive: true,
      })
      const result = await Filesystem.getUri({
        path: folder,
        directory: Directory.Data,
      })
      return result.uri
    } catch {
      return ''
    }
  }

  deleteDirectory = async (folder: string) => {
    const relative = this.cacheRelativePath(folder)
    if (relative === null) {
      return
    }
    if (typeof relative === 'string') {
      const located = await this.locateCacheEntry(folder)
      if (!located) {
        return
      }
      if (located.type === 'file') {
        await Filesystem.deleteFile({ path: located.uri }).catch(() => undefined)
        return
      }
      await Filesystem.rmdir({ path: located.uri, recursive: true }).catch(() => undefined)
      return
    }
    await Filesystem.rmdir({
      path: await this.resolveNativePath(folder),
      recursive: true,
    }).catch(() => undefined)
  }

  checkContainFiles = async (directory: DirectoryHandle, extensions: string[]) => {
    if (typeof directory !== 'string') {
      return false
    }
    const root = await this.resolveListedDirectory(directory)
    if (!root) {
      return false
    }
    const normalized = extensions.map((ext) => ext.toLowerCase())
    const stack = [root]
    while (stack.length > 0) {
      const dirPath = stack.pop()!
      const result = await Filesystem.readdir({ path: dirPath })
      for (const entry of result.files ?? []) {
        if (entry.type === 'file') {
          if (normalized.length === 0) {
            return true
          }
          const keep =
            matchesAllowedExtension(entry.name ?? '', normalized) ||
            matchesAllowedExtension(entry.uri ?? '', normalized) ||
            (this.isAndroid() && !getExtension(entry.name ?? '', true))
          if (keep) {
            return true
          }
        } else if (entry.type === 'directory' && entry.uri) {
          stack.push(this.normalizeNativePath(entry.uri))
        }
      }
    }
    return false
  }

  saveFile = async (
    data: Blob | FileSystemFileHandle | string,
    fileName: string,
    options?: SaveFileOptions,
  ) => {
    if (options?.opfs && typeof data === 'string') {
      if ((options.root ?? 'cache') !== 'library') {
        throw new Error('Unable to copy the file into the app')
      }
      const copied = await copyFileNatively(data, fileName)
      if (!copied) {
        throw new Error('Unable to copy the file into the app')
      }
      return copied
    }
    const blob = data instanceof Blob ? data : await (data as FileSystemFileHandle).getFile()
    if (options?.opfs) {
      const relative = toStableCacheRelativePath(fileName)
      if (!relative) {
        return ''
      }
      const root = options.root === 'library' ? 'library' : options.root === 'covers' ? 'covers' : 'cache'
      const storedName = root === 'covers' ? coverFileName(relative) : relative
      const path = await this.getNativePath(root, storedName)
      return this.executeSaveFile(await blob.arrayBuffer(), path)
    }
    const saveFileName = sanitizeFileName(formatSaveFileName(fileName, options?.allowAppendRandomSuffix))
    if (isImageFileName(saveFileName)) {
      const saveFileNameWithoutExtension = getFileNameWithoutExtension(saveFileName)
      const mimeType = blob.type || undefined
      const bytes = await blob.arrayBuffer()
      if (Capacitor.getPlatform() === 'android') {
        const base64 = await convertArrayBufferToBase64(bytes, false, { type: mimeType })
        if (!base64) {
          throw new Error('Could not save')
        }
        const saved = await KeepcapeCapacitor.saveImageToGallery({
          data: base64,
          fileName: saveFileNameWithoutExtension,
          mimeType,
        })
        if (!saved.uri) {
          throw new Error('Could not save')
        }
        return saved.uri
      }
      const dataUrl = await convertArrayBufferToBase64(bytes, true, { type: mimeType })
      if (!dataUrl) {
        throw new Error('Could not save')
      }
      const opts: MediaSaveOptions = {
        path: dataUrl,
        albumIdentifier: await this.ensureAlbum(),
        fileName: saveFileNameWithoutExtension,
      }
      const res = await Media.savePhoto(opts)
      return res.filePath ?? res.identifier ?? saveFileName
    }
    return this.saveAppDocument(blob, saveFileName)
  }

  saveTtsFile = async (data: ArrayBuffer | Uint8Array | Blob, path: string) =>
    this.executeSaveFile(data, path)

  deleteFiles = async (fileNames: string[]) => {
    for (const path of fileNames) {
      await this.deleteFile(path)
    }
  }

  moveFile = async (from: string, to: string) => {
    const parentIndex = Math.max(to.lastIndexOf('/'), to.lastIndexOf('\\'))
    if (parentIndex > 0) {
      await Filesystem.mkdir({ path: to.slice(0, parentIndex), recursive: true }).catch(() => undefined)
    }
    await Filesystem.rename({ from, to })
  }

  deleteFile = async (filePath: string) => {
    const relative = this.cacheRelativePath(filePath)
    if (relative === null) {
      return
    }
    if (typeof relative === 'string') {
      const located = await this.locateCacheEntry(filePath)
      if (!located || located.type !== 'file') {
        return
      }
      await Filesystem.deleteFile({ path: located.uri }).catch(() => undefined)
      return
    }
    await Filesystem.deleteFile({ path: await this.resolveNativePath(filePath) }).catch(() => undefined)
  }

  private downloadByRange = async (url: string, targetPath: string, options?: FileUrlParserOptions) => {
    const headers: Record<string, string> = {}
    if (options?.authorizationKey && options?.authorizationValue) {
      headers[options.authorizationKey] = options.authorizationValue
    }
    const partPath = `${targetPath}.part`
    const tracked = this.bindDownload(options)
    try {
      if (tracked.options.abortController?.signal.aborted) {
        throw new DOMException('The operation was aborted.', 'AbortError')
      }
      const existingLength = await this.getFileLength(partPath)
      const nativePart = await this.resolveCacheDownloadPath(partPath)
      const nativeTarget = await this.resolveCacheDownloadPath(targetPath)
      const writeSlice = async (bytes: Uint8Array, append: boolean) => {
        const data = await convertArrayBufferToBase64(
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
        )
        if (append) {
          await Filesystem.appendFile({ path: nativePart, data })
        } else {
          await Filesystem.writeFile({ path: nativePart, data, recursive: true })
        }
      }
      await pullRemoteFile({
        httpClient: this.httpClient,
        url,
        headers,
        options: tracked.options,
        appendPath: nativePart,
        existingLength,
        writeAt: async (offset, bytes) => {
          await writeSlice(bytes, offset > 0)
        },
        onFullBody: async (bytes) => {
          await this.deleteFile(partPath)
          await this.executeSaveFile(bytes, partPath)
        },
      })
      await Filesystem.deleteFile({ path: nativeTarget }).catch(() => undefined)
      await Filesystem.rename({ from: nativePart, to: nativeTarget })
      return { filePath: nativeTarget }
    } finally {
      tracked.stop()
    }
  }

  downloadFile = async (url: string, targetPath: string, options?: FileUrlParserOptions) => {
    if (typeof this.httpClient.getRange === 'function') {
      return this.downloadByRange(url, targetPath, options)
    }
    const headers: Record<string, string> = {}
    if (options?.authorizationKey && options?.authorizationValue) {
      headers[options.authorizationKey] = options.authorizationValue
    }
    const partPath = `${targetPath}.part-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    let downloadListener: { remove: () => Promise<void> } | undefined
    try {
      if (options?.fileDownloadingCallback) {
        downloadListener = await FileTransfer.addListener('progress', (progress) => {
          if (url === progress.url) {
            options.fileDownloadingCallback?.(
              progress.contentLength,
              progress.bytes,
              progress.bytes === progress.contentLength,
            )
          }
        })
      }
      const nativePart = await this.resolveCacheDownloadPath(partPath)
      const nativeTarget = await this.resolveCacheDownloadPath(targetPath)
      await FileTransfer.downloadFile({
        url,
        path: nativePart,
        method: 'GET',
        params: {},
        headers,
        readTimeout: 600000,
        connectTimeout: 600000,
        progress: true,
      })
      const length = await this.getFileLength(partPath)
      const expected = options?.fileSize
      if (length <= 0 || (expected && expected > 0 && length !== expected)) {
        throw new Error('Incomplete download')
      }
      await Filesystem.deleteFile({ path: nativeTarget }).catch(() => undefined)
      await Filesystem.rename({ from: nativePart, to: nativeTarget })
      return { filePath: nativeTarget }
    } catch (error) {
      await this.deleteFile(partPath)
      throw error
    } finally {
      await downloadListener?.remove()
    }
  }

  prepareShare = async (data: Blob, fileName: string) => {
    const token = ++this.prepareToken
    const uri = await this.getNativePath('cache', sanitizeFileName(fileName))
    await this.executeSaveFile(data, uri)
    if (token !== this.prepareToken) {
      return
    }
    this.stagedShare = { data, uri }
  }

  private saveAppDocument = async (data: Blob, fileName: string) => {
    const directory = Capacitor.getPlatform() === 'ios' ? Directory.Documents : Directory.External
    const folder = 'exports'
    await Filesystem.mkdir({ directory, path: folder, recursive: true }).catch(() => undefined)
    let relative = `${folder}/${fileName}`
    for (let index = 2; ; index += 1) {
      try {
        await Filesystem.stat({ directory, path: relative })
      } catch {
        break
      }
      if (index >= 1000) {
        throw new Error('Could not save')
      }
      relative = `${folder}/${numberedFileName(fileName, index)}`
    }
    const uri = (await Filesystem.getUri({ directory, path: relative })).uri
    if (!uri) {
      throw new Error('Could not save')
    }
    return this.executeSaveFile(data, uri)
  }

  showFile = async (url: string) => {
    await KeepcapeCapacitor.showFileInNativeApp({ url })
  }

  share = (data: Blob, _fileName: string): Promise<void> => {
    const staged = this.stagedShare
    if (!staged || staged.data !== data) {
      return Promise.reject(new Error('Sharing files is not available'))
    }
    return Share.share({ files: [staged.uri], title: 'Keepcape' }).then(
      () => undefined,
      (error: unknown) => {
        if (shareWasCancelled(error)) {
          throw new DOMException('The operation was aborted.', 'AbortError')
        }
        throw error
      },
    )
  }

  private getNativePath = async (dirName: 'cache' | 'download' | 'library' | 'covers', fileName?: string) => {
    if (dirName === 'download') {
      const appName = (await App.getInfo())?.name ?? 'keepcape'
      const path = `${appName}/download/${fileName ?? ''}`
      return (await Filesystem.getUri({ path, directory: Directory.Documents })).uri
    }
    const folder =
      dirName === 'library' ? LIBRARY_ROOT_DIR : dirName === 'covers' ? COVERS_ROOT_DIR : CACHE_ROOT_DIR
    const path = `${folder}/${fileName ?? ''}`
    return (await Filesystem.getUri({ path, directory: Directory.Data })).uri
  }

  private ensureAlbum = async () => {
    if (Capacitor.getPlatform() === 'ios') {
      return undefined
    }
    const appName = 'Keepcape'
    const { albums } = await Media.getAlbums()
    const albumsPath =
      Capacitor.getPlatform() === 'android' ? (await Media.getAlbumsPath()).path : ''
    let album =
      Capacitor.getPlatform() === 'android'
        ? albums.find((item) => item.name === appName && item.identifier.startsWith(albumsPath))
        : albums.find((item) => item.name === appName)
    if (!album) {
      await Media.createAlbum({ name: appName })
      const refreshed = await Media.getAlbums()
      album =
        Capacitor.getPlatform() === 'android'
          ? refreshed.albums.find(
              (item) => item.name === appName && item.identifier.startsWith(albumsPath),
            )
          : refreshed.albums.find((item) => item.name === appName)
    }
    return album?.identifier
  }

  private executeSaveFile = async (data: ArrayBuffer | Uint8Array | Blob, filePath: string) => {
    const path = await this.resolveNativePath(filePath)
    const fileLength =
      data instanceof Blob ? data.size : data instanceof Uint8Array ? data.byteLength : data.byteLength
    let offset = 0
    const readChunk = async (start: number, end: number) => {
      if (data instanceof ArrayBuffer) {
        return convertArrayBufferToBase64(data.slice(start, end))
      }
      if (data instanceof Uint8Array) {
        return convertArrayBufferToBase64(data.subarray(start, end))
      }
      return this.convertBlobToString(data.slice(start, end))
    }
    while (offset < fileLength) {
      const end = Math.min(offset + this.segmentSize, fileLength)
      const chunkData = await readChunk(offset, end)
      if (offset === 0) {
        await Filesystem.writeFile({
          path,
          data: chunkData,
          recursive: true,
        })
      } else {
        await Filesystem.appendFile({
          path,
          data: chunkData,
        })
      }
      offset = end
    }
    return path
  }

  private convertBlobToString = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        resolve((reader.result as string).split(',')[1] ?? '')
      }
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
}
