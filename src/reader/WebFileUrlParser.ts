import { getFileName } from '@foxycape/core/kernal/common/path'
import { checkIsHttpUrl } from '@foxycape/core/kernal/common/url'
import type { IEventEmitter, ILocale } from '@foxycape/core/kernal'
import type { IByteSource } from '@foxycape/core/kernal/io/IByteSource'
import { tryOpenHttpRange } from '@foxycape/core/kernal/io/HttpByteSource'
import { MemoryByteSource } from '@foxycape/core/kernal/io/MemoryByteSource'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { DefaultFileUrlParser } from '@foxycape/core/kernal/services/fileUrlParser/DefaultFileUrlParser'
import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { IInternalUrlBuilder } from '@foxycape/core/kernal/services/internalUrlBuilder/IInternalUrlBuilder'
import { isLocalFilePath, type IFileVisitor } from '@/fileVisitor'
import { openVisitorByteSource } from '@/fileVisitor/ChunkByteSource'
import { CacheEventNames } from '@/cache'
import type { IFilePackageProvider } from './IFilePackageProvider'
import { lookupBookshelfResource, type BookshelfResourceLookup } from './lookupBookshelfResource'
import { BOOKS_CACHE_DIR, composeRemoteCachePath, remoteCacheFileName } from '@/cache/remoteCachePath'
import {
  bindRemoteDownload,
  joinRemoteDownload,
  type RemoteCacheHit,
} from '@/cache/remoteDownloadSession'
import { HTML_EXTENSIONS } from '@/mediaTypes/html/catalog'
import type { RemoteDownloadResolver, RemoteFetchTarget } from './RemoteDownloadResolver'
import { readSyncFileUrl } from './SyncFilePackageProvider'

const isFetchableHttpUrl = (url: string) => checkIsHttpUrl(url)

/** The HTML parser fetches a url again unless the bytes are already loaded. */
const isHtmlExtension = (extension?: string) =>
  (HTML_EXTENSIONS as readonly string[]).includes(extension?.toLowerCase() ?? '')

const positiveByteSize = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0

const isFileNotFoundError = (error: unknown) =>
  Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'file-not-found')

export class WebFileUrlParser extends DefaultFileUrlParser {
  constructor(
    httpClient: IHttpClient,
    internalUrlBuilder: IInternalUrlBuilder,
    locale: ILocale,
    private readonly resolvers: readonly RemoteDownloadResolver[] = [],
    readonly filePackages?: IFilePackageProvider,
    protected readonly fileVisitor?: IFileVisitor,
    private readonly events?: Pick<IEventEmitter, 'emit'>,
    private readonly bookshelfLookup?: BookshelfResourceLookup,
  ) {
    super(httpClient, internalUrlBuilder, locale)
  }

  private lookupShelfResource(simpleId?: string) {
    return lookupBookshelfResource({ simpleId }, this.bookshelfLookup)
  }

  /**
   * A private-directory path such as `77931.epub` is not an http URL.
   * Resolving it against the page origin fetches the site shell instead of the book.
   */
  protected override async parseBasicUrl(url: any, options?: FileUrlParserOptions) {
    const syncId = readSyncFileUrl(url)
    if (syncId) {
      return this.parseSyncFile(url, syncId, options)
    }
    if (
      typeof url === 'string' &&
      !isFetchableHttpUrl(url) &&
      !isLocalFilePath(url) &&
      (await this.isStoredVisitorFile(url))
    ) {
      return this.parseStoredVisitorFile(url, options)
    }
    return super.parseBasicUrl(url, options)
  }

  protected override async fetchFromUrl(
    url: string,
    options?: FileUrlParserOptions,
  ): Promise<ArrayBuffer> {
    if (!isFetchableHttpUrl(url)) {
      if (isLocalFilePath(url) || (await this.canReadThroughVisitor(url))) {
        return this.fetchFromVisitor(url, options)
      }
      return super.fetchFromUrl(url, options)
    }
    const resolved = await this.withOpdsCorsProxy(await this.withKnownFileSize(options))
    if (await this.shouldPersistRemoteDownload(url, resolved)) {
      return this.downloadRemotePackage(url, resolved)
    }
    const direct = await this.prepareDirectFetch(resolved)
    if (direct) {
      return super.fetchFromUrl(direct.url, direct.options)
    }
    return this.authorize(resolved, (prepared) => super.fetchFromUrl(url, prepared))
  }

  protected override async createByteSourceFromString(
    url: string,
    options?: FileUrlParserOptions,
  ): Promise<IByteSource> {
    if (!isFetchableHttpUrl(url)) {
      return super.createByteSourceFromString(url, options)
    }
    const sized = await this.withKnownFileSize(options)
    if (sized?.preferRemoteRange) {
      const ranged = await this.openPreferredRemoteRange(url, sized)
      if (ranged) {
        return ranged
      }
    }
    if (await this.shouldPersistRemoteDownload(url, sized)) {
      const cached = await this.ensureRemoteCached(url, await this.withOpdsCorsProxy(sized))
      if (cached.cachePath && this.fileVisitor) {
        const source = await openVisitorByteSource(cached.cachePath, this.fileVisitor)
        if (source) {
          return source
        }
        return new MemoryByteSource(await this.readCachedBytes(cached, sized))
      }
    }
    const data = await this.fetchFromUrl(url, sized)
    return new MemoryByteSource(data)
  }

  /**
   * Range reads for a cover extract. A usable cache is reused.
   * An incomplete cache is left in place. Undefined means the whole file
   * should be downloaded and stored by the caller.
   */
  private async openPreferredRemoteRange(
    url: string,
    options?: FileUrlParserOptions,
  ): Promise<IByteSource | undefined> {
    const resolved = await this.withOpdsCorsProxy(options)
    const cached = await this.openUsableCachedSource(url, resolved)
    if (cached) {
      return cached
    }
    const direct = await this.prepareDirectFetch(resolved)
    if (direct) {
      return tryOpenHttpRange(this.httpClient, direct.url, direct.options)
    }
    return this.authorize(resolved, (prepared) => tryOpenHttpRange(this.httpClient, url, prepared))
  }

  private async openUsableCachedSource(
    url: string,
    options?: FileUrlParserOptions,
  ): Promise<IByteSource | undefined> {
    if (!(await this.shouldPersistRemoteDownload(url, options)) || !this.fileVisitor) {
      return undefined
    }
    const visitor = this.fileVisitor
    const cachePath = await composeRemoteCachePath(visitor, {
      simpleId: options?.id,
      extension: options?.extension,
      fallbackName: getFileName(url),
    })
    if (!cachePath) {
      return undefined
    }
    const expectedSize = await this.expectedRemoteSize(options)
    if (!(await this.isUsableCache(visitor, cachePath, expectedSize))) {
      return undefined
    }
    return openVisitorByteSource(cachePath, visitor)
  }

  private async withOpdsCorsProxy(options?: FileUrlParserOptions) {
    if (options?.requireCORSProxy || !options?.id) {
      return options
    }
    const resource = await this.lookupShelfResource(options.id)
    if (resource?.from !== 'opds') {
      return options
    }
    return { ...options, requireCORSProxy: true }
  }

  private async shouldPersistRemoteDownload(url: string, options?: FileUrlParserOptions) {
    if (!isFetchableHttpUrl(url)) {
      return false
    }
    if (!this.fileVisitor?.supportFileSystem?.()) {
      return false
    }
    if (!options?.id) {
      return false
    }
    const resource = await this.lookupShelfResource(options.id)
    return Boolean(resource)
  }

  private async isStoredVisitorFile(url: string) {
    if (!url || !this.fileVisitor) {
      return false
    }
    try {
      return await this.fileVisitor.exists(url)
    } catch {
      return false
    }
  }

  private async parseStoredVisitorFile(url: string, options?: FileUrlParserOptions) {
    if (options?.requireMaterializedFile) {
      const data = await this.fetchFromVisitor(url, options)
      return {
        mainUrl: url,
        data,
        byteSource: new MemoryByteSource(data),
        base: '',
        requireCalculateFileSymbolCount: true,
      }
    }
    if (!this.fileVisitor) {
      throw new Error('Unable to access the file')
    }
    const byteSource = await openVisitorByteSource(url, this.fileVisitor)
    if (!byteSource) {
      throw new Error('Unable to access the file')
    }
    return {
      mainUrl: url,
      byteSource,
      base: '',
      requireCalculateFileSymbolCount: true,
    }
  }

  private async canReadThroughVisitor(url: string) {
    if (!this.fileVisitor) {
      return false
    }
    return (await this.fileVisitor.getFileLength(url)) > 0
  }

  protected async readLocalFile(url: string, options?: FileUrlParserOptions) {
    if (!this.fileVisitor) {
      throw new Error('Unable to access the file')
    }
    const blob = await this.fileVisitor.readFile(url)
    if (!blob?.size) {
      throw new Error('Unable to access the file')
    }
    options?.fileDownloadingCallback?.(blob.size, blob.size, true)
    return blob.arrayBuffer()
  }

  protected async fetchFromVisitor(url: string, options?: FileUrlParserOptions) {
    try {
      return await this.readLocalFile(url, options)
    } catch (error) {
      const remote = await this.tryFetchRemotePackage(options, url)
      if (remote) {
        return remote
      }
      throw error
    }
  }

  protected async tryFetchRemotePackage(
    options?: FileUrlParserOptions,
    failedUrl?: string,
  ): Promise<ArrayBuffer | undefined> {
    if (this.filePackages?.download) {
      return this.tryFetchSyncFile(options)
    }
    const resource = await this.lookupShelfResource(options?.id)
    const remoteId = resource?.remoteResourceId?.trim()
    if (!remoteId || !this.filePackages) {
      return undefined
    }
    try {
      const filePackage = await this.filePackages.get(remoteId, true)
      const downloadUrl = filePackage?.fileUrl
      if (typeof downloadUrl !== 'string' || !downloadUrl) {
        return undefined
      }
      return await this.downloadRemotePackage(downloadUrl, options)
    } catch (error) {
      if (isFileNotFoundError(error)) {
        throw error
      }
      return undefined
    }
  }

  private async tryFetchSyncFile(options?: FileUrlParserOptions) {
    const id = options?.id
    if (!id) {
      return undefined
    }
    try {
      const filePackage = await this.filePackages?.get(id)
      if (!filePackage) {
        return undefined
      }
      const cached = await this.ensureSyncFileCached(id, {
        ...options,
        extension: options?.extension || filePackage.extension,
        fileSize: filePackage.fileSize ?? options?.fileSize,
      })
      return await this.readCachedBytes(cached, options)
    } catch (error) {
      if (isFileNotFoundError(error)) {
        throw error
      }
      return undefined
    }
  }

  private async parseSyncFile(url: string, id: string, options?: FileUrlParserOptions) {
    const cached = await this.ensureSyncFileCached(id, options)
    const result = { mainUrl: url, base: '', requireCalculateFileSymbolCount: true }
    if (!options?.requireMaterializedFile && !isHtmlExtension(options?.extension)) {
      if (cached.cachePath && this.fileVisitor) {
        const byteSource = await openVisitorByteSource(cached.cachePath, this.fileVisitor)
        if (byteSource) {
          return { ...result, byteSource }
        }
      }
      return { ...result, byteSource: new MemoryByteSource(await this.readCachedBytes(cached)) }
    }
    const data = await this.readCachedBytes(cached, options)
    return { ...result, data, byteSource: new MemoryByteSource(data) }
  }

  /** Downloads a synced book into the reading cache. Without a usable cache the bytes stay in memory. */
  private async ensureSyncFileCached(
    id: string,
    options?: FileUrlParserOptions,
  ): Promise<RemoteCacheHit> {
    const filePackages = this.filePackages
    if (!filePackages?.download) {
      throw new Error('Unable to access the file')
    }
    const download = async (progress: FileUrlParserOptions['fileDownloadingCallback']) => {
      const bound = bindRemoteDownload({ ...options, fileDownloadingCallback: progress })
      try {
        return await filePackages.download!(id, bound.options)
      } finally {
        bound.stop()
      }
    }
    const visitor = this.fileVisitor
    const name = { simpleId: id, extension: options?.extension }
    const cachePath = visitor?.supportFileSystem?.() ? await composeRemoteCachePath(visitor, name) : ''
    if (!visitor || !cachePath) {
      return joinRemoteDownload(`sync:${id}`, options, async (progress) => ({
        cachePath: '',
        data: await download(progress),
      }))
    }
    const expectedSize = await this.expectedRemoteSize({ ...options, id })
    return joinRemoteDownload(cachePath, options, async (progress) => {
      if (await this.isUsableCache(visitor, cachePath, expectedSize)) {
        return { cachePath }
      }
      const data = await download(progress)
      try {
        if (await visitor.exists(cachePath)) {
          await visitor.deleteFile(cachePath)
        }
        // Relative, because native visitors only accept cache-relative names here.
        const saved = await visitor.saveFile(
          data,
          `${BOOKS_CACHE_DIR}/${remoteCacheFileName(name)}`,
          { opfs: true },
        )
        if (!saved) {
          return { cachePath: '', data }
        }
      } catch {
        await visitor.deleteFile(cachePath).catch(() => undefined)
        return { cachePath: '', data }
      }
      this.events?.emit(CacheEventNames.BytesChanged)
      return { cachePath, data }
    })
  }

  protected async downloadRemotePackage(downloadUrl: string, options?: FileUrlParserOptions) {
    const cached = await this.ensureRemoteCached(downloadUrl, options)
    if (!cached.cachePath) {
      return super.fetchFromUrl(downloadUrl, options)
    }
    return this.readCachedBytes(cached, options)
  }

  private async ensureRemoteCached(
    downloadUrl: string,
    options?: FileUrlParserOptions,
  ): Promise<{ cachePath: string; data?: Blob }> {
    if (!this.fileVisitor) {
      return { cachePath: '' }
    }
    const visitor = this.fileVisitor
    if (!visitor.supportFileSystem()) {
      return { cachePath: '' }
    }
    const cachePath = await composeRemoteCachePath(visitor, {
      simpleId: options?.id,
      extension: options?.extension,
      fallbackName: getFileName(downloadUrl),
    })
    if (!cachePath) {
      return { cachePath: '' }
    }
    const expectedSize = await this.expectedRemoteSize(options)
    return joinRemoteDownload(cachePath, options, async (progress) => {
      if (await this.isUsableCache(visitor, cachePath, expectedSize)) {
        return { cachePath }
      }
      if (await visitor.exists(cachePath)) {
        await visitor.deleteFile?.(cachePath)?.catch(() => undefined)
      }
      const direct = await this.prepareDirectFetch(options)
      const bytesUrl = direct?.url ?? downloadUrl
      const requestOptions = direct?.options ?? options
      const downloaded = await this.authorize(requestOptions, (prepared) =>
        this.downloadIntoCache(bytesUrl, cachePath, prepared, progress, expectedSize),
      )
      this.events?.emit(CacheEventNames.BytesChanged)
      return { cachePath, data: downloaded.data }
    })
  }

  private async prepareDirectFetch(options?: FileUrlParserOptions): Promise<RemoteFetchTarget | undefined> {
    for (const resolver of this.resolvers) {
      const target = await resolver.prepareDirectFetch?.(options)
      if (target) {
        return target
      }
    }
    return undefined
  }

  private authorize = async <T>(
    options: FileUrlParserOptions | undefined,
    run: (prepared: FileUrlParserOptions | undefined) => Promise<T>,
  ): Promise<T> => {
    const authorizers = this.resolvers.filter((resolver) => resolver.authorize)
    const chain = authorizers.reduceRight<
      (prepared: FileUrlParserOptions | undefined) => Promise<T>
    >(
      (next, resolver) => (prepared) => resolver.authorize!(prepared, next),
      run,
    )
    return chain(options)
  }

  private downloadIntoCache = async (
    downloadUrl: string,
    cachePath: string,
    options: FileUrlParserOptions | undefined,
    progress: FileUrlParserOptions['fileDownloadingCallback'],
    expectedSize: number,
  ) => {
    const visitor = this.fileVisitor
    if (!visitor) {
      throw new Error('Unable to access the file')
    }
    return visitor.downloadFile(downloadUrl, cachePath, {
      ...options,
      ...(expectedSize > 0 ? { fileSize: expectedSize } : {}),
      fileDownloadingCallback: progress,
    })
  }

  /** Stored bookshelf size, then a caller-supplied length. Zero means the download should probe. */
  private async expectedRemoteSize(options?: FileUrlParserOptions) {
    if (options?.id) {
      const resource = await this.lookupShelfResource(options.id)
      const stored = positiveByteSize(resource?.size)
      if (stored > 0) {
        return stored
      }
    }
    return positiveByteSize(options?.fileSize)
  }

  private async withKnownFileSize(options?: FileUrlParserOptions) {
    const known = await this.expectedRemoteSize(options)
    if (known <= 0 || positiveByteSize(options?.fileSize) === known) {
      return options
    }
    return Object.assign(new FileUrlParserOptions(), options, { fileSize: known })
  }

  private async isUsableCache(
    visitor: { exists: (file: string) => Promise<boolean>; getFileLength: (file: string) => Promise<number> },
    cachePath: string,
    expectedSize: number,
  ) {
    if (!(await visitor.exists(cachePath))) {
      return false
    }
    let length = 0
    try {
      length = await visitor.getFileLength(cachePath)
    } catch {
      return false
    }
    if (expectedSize > 0) {
      return length === expectedSize
    }
    return length > 0
  }

  private async readCachedBytes(
    cached: { cachePath: string; data?: Blob },
    options?: FileUrlParserOptions,
  ): Promise<ArrayBuffer> {
    if (cached.data?.size) {
      return cached.data.arrayBuffer()
    }
    return this.readLocalFile(cached.cachePath, options)
  }
}
