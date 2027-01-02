import { convertArrayBufferToBase64 } from '@foxycape/core/kernal/common/buffer'
import { formatSaveFileName } from '@foxycape/core/kernal/common/path'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { coverFileName, isCoverPath, isLibraryBookPath, placeInCache } from '@/lib/cachePath'
import { pullRemoteFile } from '@/fileVisitor/rangedDownload'
import { sanitizeFileName } from '@/fileVisitor/sanitizeFileName'
import { isImageFileName } from '@/fileVisitor/visibleSave'
import {
  isFileSystemFileHandle,
  WebFileVisitor,
  type DirectoryHandle,
  type FileHandle,
  type FileVisitorOptions,
  type IOPFSWorker,
  type SaveFileOptions,
} from '@/fileVisitor'
import type { IKVStorage } from '@/storage/IKVStorage'
import { callHarmony, isHarmonyShell } from './HarmonyBridge'
import {
  harmonyCacheDirectory,
  harmonyLibraryDirectory,
  harmonyDirectorySize,
  HARMONY_FS_CHUNK_BYTES,
  mkdirHarmony,
  readHarmonyChunk,
  removeHarmonyDirectory,
  removeHarmonyFile,
  renameHarmonyPath,
  statHarmonyPath,
  writeHarmonyBytes,
} from './harmonyFs'

type SavedUri = {
  uri?: string
}

type PickedFile = {
  uri?: string
}

type PickedFiles = {
  files?: PickedFile[]
}

const savedUri = (result: unknown) => {
  if (!result || typeof result !== 'object' || !('uri' in result)) {
    return ''
  }
  const uri = (result as SavedUri).uri
  return typeof uri === 'string' ? uri : ''
}

const asShareError = (error: unknown) => {
  const message = error instanceof Error ? error.message : ''
  if (/abort|cancel|refus/i.test(message)) {
    return new DOMException(message || 'Share cancelled', 'AbortError')
  }
  return error instanceof Error ? error : new Error('Harmony call failed')
}

const openStagedShare = (): Promise<void> => {
  const pending = callHarmony('showShare')
  return pending.then(
    () => undefined,
    (error: unknown) => {
      throw asShareError(error)
    },
  )
}

const filePayload = async (data: Blob, fileName: string, mimeType: string) => {
  const encoded = await convertArrayBufferToBase64(await data.arrayBuffer(), false, {
    type: data.type || undefined,
  })
  if (!encoded) {
    return undefined
  }
  return {
    data: encoded,
    fileName,
    mimeType,
  }
}

const abortError = () => new DOMException('The operation was aborted.', 'AbortError')

/**
 * Private books and caches live under the app files directory.
 * Pictures go to the system gallery. Other exported files stay in the app files
 * directory, and image shares open the system share panel.
 */
export class HarmonyFileVisitor extends WebFileVisitor {
  private nativeCacheDirectory: string | undefined
  private nativeLibraryDirectory: string | undefined
  private nativeCoversDirectory: string | undefined
  private stagedShare: Blob | undefined

  constructor(
    private readonly harmonyHttp: IHttpClient,
    storage: IKVStorage,
    opfsWorker: IOPFSWorker,
    options?: FileVisitorOptions,
  ) {
    super(harmonyHttp, storage, opfsWorker, options)
  }

  override supportFileSystem = () => true

  override chooseFiles = async (supportFileExtensions: string[], multiple?: boolean): Promise<FileHandle[]> => {
    if (!isHarmonyShell()) {
      return super.chooseFiles(supportFileExtensions, multiple)
    }
    const picked = await callHarmony<PickedFiles>('pickFiles', {
      suffixes: supportFileExtensions.join(','),
      multiple: Boolean(multiple),
    })
    const files = Array.isArray(picked?.files) ? picked.files : []
    const handles: FileHandle[] = []
    for (const item of files) {
      const uri = typeof item?.uri === 'string' ? item.uri.trim() : ''
      if (uri) {
        handles.push(uri)
      }
    }
    return handles
  }

  private cachePath = async (path: string) => {
    if (isCoverPath(path)) {
      return this.coversPath(path)
    }
    if (isLibraryBookPath(path)) {
      return path.trim()
    }
    const cacheDir = (await this.getCacheDirectory())?.trim() ?? ''
    return placeInCache(cacheDir, path)
  }

  private libraryPath = async (path: string) => placeInCache((await this.getLibraryDirectory()).trim(), path)

  private coversPath = async (path: string) =>
    placeInCache((await this.getCoversDirectory()).trim(), coverFileName(path))

  private getCoversDirectory = async () => {
    if (this.nativeCoversDirectory !== undefined) {
      return this.nativeCoversDirectory
    }
    const library = (await this.getLibraryDirectory()).replace(/\\/g, '/')
    const covers = library.replace(/\/books\/?$/i, '/covers/')
    if (!covers || covers === library) {
      throw new Error('Unable to access the file')
    }
    this.nativeCoversDirectory = covers.endsWith('/') ? covers : `${covers}/`
    await mkdirHarmony(this.nativeCoversDirectory)
    return this.nativeCoversDirectory
  }

  private getLibraryDirectory = async () => {
    if (this.nativeLibraryDirectory !== undefined) {
      return this.nativeLibraryDirectory
    }
    const directory = (await harmonyLibraryDirectory()).trim()
    if (!directory) {
      throw new Error('Unable to access the file')
    }
    this.nativeLibraryDirectory = directory.endsWith('/') ? directory : `${directory}/`
    return this.nativeLibraryDirectory
  }

  override async getCacheDirectory(): Promise<string> {
    if (this.nativeCacheDirectory !== undefined) {
      return this.nativeCacheDirectory
    }
    const directory = (await harmonyCacheDirectory()).trim()
    if (!directory) {
      throw new Error('Unable to access the file')
    }
    this.nativeCacheDirectory = directory.endsWith('/') ? directory : `${directory}/`
    return this.nativeCacheDirectory
  }

  override async setCacheDirectory(_folder: string): Promise<void> {}

  override async readFile(file: FileHandle): Promise<Blob> {
    if (typeof file !== 'string') {
      return super.readFile(file)
    }
    const path = await this.cachePath(file)
    if (!(await this.exists(path))) {
      return new Blob()
    }
    const size = await this.getFileLength(path)
    if (size <= 0) {
      return new Blob()
    }
    const bytes = await this.readFileChunk(path, 0, size)
    if (bytes.byteLength === 0) {
      return new Blob()
    }
    return new Blob([new Uint8Array(bytes).buffer])
  }

  readFileChunk = async (file: string, offset: number, fileLength: number): Promise<Uint8Array> => {
    if (!file || fileLength <= 0 || offset < 0) {
      return new Uint8Array(0)
    }
    return readHarmonyChunk(await this.cachePath(file), offset, fileLength)
  }

  override async getFileLength(file: FileHandle): Promise<number> {
    if (file instanceof File) {
      return file.size
    }
    if (isFileSystemFileHandle(file)) {
      return (await file.getFile()).size
    }
    if (typeof file !== 'string' || !file.trim()) {
      return 0
    }
    try {
      const stat = await statHarmonyPath(await this.cachePath(file))
      if (!stat.exists || stat.directory) {
        return 0
      }
      return stat.size
    } catch {
      return 0
    }
  }

  override async exists(file: FileHandle): Promise<boolean> {
    if (typeof file !== 'string') {
      return super.exists(file)
    }
    if (!file.trim()) {
      return false
    }
    try {
      return (await statHarmonyPath(await this.cachePath(file))).exists
    } catch {
      return false
    }
  }

  override async getDirectorySize(path: DirectoryHandle): Promise<number> {
    if (typeof path !== 'string' || !path.trim()) {
      return 0
    }
    try {
      return await harmonyDirectorySize(await this.cachePath(path))
    } catch {
      return 0
    }
  }

  override async createDirectory(folder: string): Promise<string> {
    if (!folder.trim()) {
      return ''
    }
    const path = await this.cachePath(folder)
    await mkdirHarmony(path)
    return path
  }

  override async deleteDirectory(folder: string): Promise<void> {
    if (!folder.trim()) {
      return
    }
    await removeHarmonyDirectory(await this.cachePath(folder))
  }

  override async deleteFile(filePath: string): Promise<void> {
    if (!filePath.trim()) {
      return
    }
    await removeHarmonyFile(await this.cachePath(filePath))
  }

  override moveFile = async (from: string, to: string) => {
    const source = await this.cachePath(from)
    const target = await this.cachePath(to)
    if (!source || !target || source === target) {
      return
    }
    const parentIndex = target.lastIndexOf('/')
    if (parentIndex > 0) {
      await this.createDirectory(target.slice(0, parentIndex))
    }
    const renamed = await renameHarmonyPath(source, target)
    if (!renamed) {
      throw new Error('Unable to move the file')
    }
  }

  private savePrivateFile = async (
    data: Blob | FileSystemFileHandle | string,
    fileName: string,
    root: 'cache' | 'library' | 'covers' = 'cache',
  ) => {
    if (!fileName.trim()) {
      return ''
    }
    if (typeof data === 'string') {
      throw new Error('Unable to copy the file into the app')
    }
    const blob = data instanceof Blob ? data : await data.getFile()
    const path =
      root === 'library'
        ? await this.libraryPath(fileName)
        : root === 'covers'
          ? await this.coversPath(fileName)
          : await this.cachePath(fileName)
    try {
      let offset = 0
      let truncate = true
      if (blob.size === 0) {
        await writeHarmonyBytes(path, 0, new Uint8Array(0), true)
        return path
      }
      while (offset < blob.size) {
        const end = Math.min(offset + HARMONY_FS_CHUNK_BYTES, blob.size)
        const bytes = new Uint8Array(await blob.slice(offset, end).arrayBuffer())
        await writeHarmonyBytes(path, offset, bytes, truncate)
        truncate = false
        offset = end
      }
      return path
    } catch (error) {
      await removeHarmonyFile(path).catch(() => undefined)
      throw error
    }
  }

  override async saveFile(
    data: Blob | FileSystemFileHandle | string,
    fileName: string,
    options?: SaveFileOptions,
  ): Promise<string> {
    if (options?.opfs) {
      return this.savePrivateFile(
        data,
        fileName,
        options.root === 'library' ? 'library' : options.root === 'covers' ? 'covers' : 'cache',
      )
    }
    if (typeof data === 'string') {
      throw new Error('Unable to copy the file into the app')
    }
    const blob = data instanceof Blob ? data : await data.getFile()
    const saveName = sanitizeFileName(formatSaveFileName(fileName, options?.allowAppendRandomSuffix))
    if (isImageFileName(saveName)) {
      const payload = await filePayload(blob, saveName, blob.type || 'image/png')
      if (!payload) {
        throw new Error('Could not save')
      }
      return savedUri(await callHarmony<SavedUri>('saveImage', payload))
    }
    const payload = await filePayload(blob, saveName, blob.type || 'application/octet-stream')
    if (!payload) {
      throw new Error('Could not save')
    }
    const method = options?.chooseLocation ? 'saveDocument' : 'saveAppDocument'
    return savedUri(await callHarmony<SavedUri>(method, payload))
  }

  override async downloadFile(
    url: string,
    targetPath: string,
    options?: FileUrlParserOptions,
  ): Promise<{ filePath: string; data?: Blob }> {
    const headers: Record<string, string> = {}
    if (options?.authorizationKey && options?.authorizationValue) {
      headers[options.authorizationKey] = options.authorizationValue
    }
    const placed = await this.cachePath(targetPath)
    const partPath = `${placed}.part`
    const writePart = async (offset: number, bytes: Uint8Array, truncate: boolean) => {
      await writeHarmonyBytes(partPath, offset, bytes, truncate)
    }
    try {
      if (typeof this.harmonyHttp.getRange === 'function') {
        const tracked = this.bindDownload(options)
        try {
          if (tracked.options.abortController?.signal.aborted) {
            throw abortError()
          }
          const existingLength = await this.getFileLength(partPath).catch(() => 0)
          await pullRemoteFile({
            httpClient: this.harmonyHttp,
            url,
            headers: Object.keys(headers).length ? headers : undefined,
            options: tracked.options,
            appendPath: partPath,
            existingLength: Number(existingLength) || 0,
            writeAt: async (offset, bytes) => {
              await writePart(offset, bytes, offset === 0)
            },
            onFullBody: async (bytes) => {
              await removeHarmonyFile(partPath).catch(() => undefined)
              await writePart(0, bytes, true)
            },
          })
          if (tracked.options.abortController?.signal.aborted) {
            throw abortError()
          }
        } finally {
          tracked.stop()
        }
      } else {
        if (options?.abortController?.signal.aborted) {
          throw abortError()
        }
        const data = (await this.harmonyHttp.get(url, {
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
          throw abortError()
        }
        if (!(data instanceof ArrayBuffer) || data.byteLength === 0) {
          throw new Error('Incomplete download')
        }
        if (options?.fileSize && options.fileSize > 0 && data.byteLength !== options.fileSize) {
          throw new Error('Incomplete download')
        }
        await writePart(0, new Uint8Array(data), true)
      }
      await removeHarmonyFile(placed).catch(() => undefined)
      const renamed = await renameHarmonyPath(partPath, placed)
      if (!renamed) {
        throw new Error('Unable to store the downloaded file')
      }
      return { filePath: placed }
    } catch (error) {
      await removeHarmonyFile(partPath).catch(() => undefined)
      throw error
    }
  }

  showFile = async (url: string) => {
    if (!url) {
      return
    }
    await callHarmony('showFile', { url })
  }

  prepareShare = async (data: Blob, fileName: string) => {
    const saveName = sanitizeFileName(fileName) || 'image.png'
    const payload = await filePayload(data, saveName, data.type || 'image/png')
    if (!payload) {
      throw new Error('Unable to access the file')
    }
    await callHarmony('stageShare', payload)
    this.stagedShare = data
  }

  override share = (data: Blob, fileName: string): Promise<void> => {
    if (this.stagedShare === data) {
      return openStagedShare()
    }
    return this.prepareShare(data, fileName).then(() => openStagedShare())
  }
}
