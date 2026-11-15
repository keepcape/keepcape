import { getFileName } from '@foxycape/core/kernal/common/path'
import { checkIsHttpUrl } from '@foxycape/core/kernal/common/url'
import type { IByteSource } from '@foxycape/core/kernal/io/IByteSource'
import { tryOpenHttpRange } from '@foxycape/core/kernal/io/HttpByteSource'
import { MemoryByteSource } from '@foxycape/core/kernal/io/MemoryByteSource'
import { DefaultFileUrlParser } from '@foxycape/core/kernal/services/fileUrlParser/DefaultFileUrlParser'
import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { isLocalFilePath } from '@/bookshelf/fileHandle'
import {
  downloadGoogleDriveFile,
  withGoogleDriveAuth,
} from '@/bookshelf/google-drive/googleDriveDownload'
import { withOneDriveAuth } from '@/bookshelf/onedrive/oneDriveDownload'
import {
  dropboxResolvedOptions,
  isDropboxShelfFile,
  resolveDropboxDownloadUrl,
} from '@/bookshelf/dropbox/dropboxDownload'
import {
  baiduResolvedOptions,
  isBaiduShelfFile,
  resolveBaiduDownloadUrl,
} from '@/bookshelf/baidu/baiduDownload'
import { openVisitorByteSource } from '@/fileVisitor/ChunkByteSource'
import { invalidateAppCacheItems } from '@/app-shell/appCache'
import { getHostContext, hasHostContext } from '@/hostContext'
import { getFilePackage } from './FilePackageStore'
import { lookupBookshelfResource } from './lookupBookshelfResource'
import { composeRemoteCachePath } from './remoteCachePath'
import { joinRemoteDownload } from './remoteDownloadSession'

const isFetchableHttpUrl = (url: string) => checkIsHttpUrl(url)

const positiveByteSize = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0

const isFileNotFoundError = (error: unknown) =>
  Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'file-not-found')

export class WebFileUrlParser extends DefaultFileUrlParser {
  /**
   * A private-directory path such as `77931.epub` is not an http URL.
   * Resolving it against the page origin fetches the site shell instead of the book.
   */
  protected override async parseBasicUrl(url: any, options?: FileUrlParserOptions) {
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

  protected override async getDataFromStringUrl(
    url: string,
    options?: FileUrlParserOptions,
  ): Promise<ArrayBuffer> {
    if (isFetchableHttpUrl(url)) {
      return this.getDataFromNetworkUrl(url, options)
    }
    if (isLocalFilePath(url) || (await this.canReadThroughVisitor(url))) {
      return this.readThroughVisitor(url, options)
    }
    return super.getDataFromStringUrl(url, options)
  }

  protected override async getDataFromNetworkUrl(
    url: string,
    options?: FileUrlParserOptions,
  ): Promise<ArrayBuffer> {
    const resolved = await this.withOpdsCorsProxy(await this.withKnownFileSize(options))
    if (isLocalFilePath(url)) {
      return this.readThroughVisitor(url, resolved)
    }
    if (await this.shouldPersistRemoteDownload(url, resolved)) {
      return this.downloadRemotePackage(url, resolved)
    }
    if (await isDropboxShelfFile(resolved)) {
      const link = await resolveDropboxDownloadUrl(resolved)
      return super.getDataFromNetworkUrl(link, dropboxResolvedOptions(resolved))
    }
    if (await isBaiduShelfFile(resolved)) {
      const link = await resolveBaiduDownloadUrl(resolved)
      return super.getDataFromNetworkUrl(link, baiduResolvedOptions(resolved))
    }
    return withGoogleDriveAuth(resolved, (prepared) =>
      withOneDriveAuth(prepared, (next) => super.getDataFromNetworkUrl(url, next)),
    )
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
      if (cached.cachePath && hasHostContext()) {
        const source = await openVisitorByteSource(cached.cachePath, getHostContext().fileVisitor)
        if (source) {
          return source
        }
        return new MemoryByteSource(await this.readCachedBytes(cached, sized))
      }
    }
    const data = await this.getDataFromNetworkUrl(url, sized)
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
    if (await isDropboxShelfFile(resolved)) {
      const link = await resolveDropboxDownloadUrl(resolved)
      return tryOpenHttpRange(this.httpClient, link, dropboxResolvedOptions(resolved))
    }
    if (await isBaiduShelfFile(resolved)) {
      const link = await resolveBaiduDownloadUrl(resolved)
      return tryOpenHttpRange(this.httpClient, link, baiduResolvedOptions(resolved))
    }
    return withGoogleDriveAuth(resolved, (prepared) =>
      withOneDriveAuth(prepared, (next) => tryOpenHttpRange(this.httpClient, url, next)),
    )
  }

  private async openUsableCachedSource(
    url: string,
    options?: FileUrlParserOptions,
  ): Promise<IByteSource | undefined> {
    if (!(await this.shouldPersistRemoteDownload(url, options)) || !hasHostContext()) {
      return undefined
    }
    const visitor = getHostContext().fileVisitor
    const cachePath = await composeRemoteCachePath({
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
    const resource = await lookupBookshelfResource({ simpleId: options.id })
    if (resource?.from !== 'opds') {
      return options
    }
    return { ...options, requireCORSProxy: true }
  }

  private async shouldPersistRemoteDownload(url: string, options?: FileUrlParserOptions) {
    if (!isFetchableHttpUrl(url)) {
      return false
    }
    if (!hasHostContext() || !getHostContext().fileVisitor.supportFileSystem?.()) {
      return false
    }
    if (!options?.id) {
      return false
    }
    const resource = await lookupBookshelfResource({ simpleId: options.id })
    return Boolean(resource)
  }

  private async isStoredVisitorFile(url: string) {
    if (!url || !hasHostContext()) {
      return false
    }
    try {
      return await getHostContext().fileVisitor.exists(url)
    } catch {
      return false
    }
  }

  private async parseStoredVisitorFile(url: string, options?: FileUrlParserOptions) {
    if (options?.requireMaterializedFile) {
      const data = await this.readThroughVisitor(url, options)
      return {
        mainUrl: url,
        data,
        byteSource: new MemoryByteSource(data),
        base: '',
        requireCalculateFileSymbolCount: true,
      }
    }
    const byteSource = await openVisitorByteSource(url, getHostContext().fileVisitor)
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
    if (!hasHostContext()) {
      return false
    }
    return (await getHostContext().fileVisitor.getFileLength(url)) > 0
  }

  protected async readLocalThroughVisitor(url: string, options?: FileUrlParserOptions) {
    if (!hasHostContext()) {
      throw new Error('Unable to access the file')
    }
    const blob = await getHostContext().fileVisitor.readFile(url)
    if (!blob?.size) {
      throw new Error('Unable to access the file')
    }
    options?.fileDownloadingCallback?.(blob.size, blob.size, true)
    return blob.arrayBuffer()
  }

  protected async readThroughVisitor(url: string, options?: FileUrlParserOptions) {
    try {
      return await this.readLocalThroughVisitor(url, options)
    } catch (error) {
      const remote = await this.tryReadRemotePackage(options, url)
      if (remote) {
        return remote
      }
      throw error
    }
  }

  protected async tryReadRemotePackage(
    options?: FileUrlParserOptions,
    failedUrl?: string,
  ): Promise<ArrayBuffer | undefined> {
    const resource = await lookupBookshelfResource({ simpleId: options?.id })
    const remoteId = resource?.remoteResourceId?.trim()
    if (!remoteId) {
      return undefined
    }
    try {
      const filePackage = await getFilePackage(remoteId, true)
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

  protected async downloadRemotePackage(downloadUrl: string, options?: FileUrlParserOptions) {
    const cached = await this.ensureRemoteCached(downloadUrl, options)
    if (!cached.cachePath) {
      return super.getDataFromNetworkUrl(downloadUrl, options)
    }
    return this.readCachedBytes(cached, options)
  }

  private async ensureRemoteCached(
    downloadUrl: string,
    options?: FileUrlParserOptions,
  ): Promise<{ cachePath: string; data?: Blob }> {
    if (!hasHostContext()) {
      return { cachePath: '' }
    }
    const visitor = getHostContext().fileVisitor
    if (!visitor.supportFileSystem()) {
      return { cachePath: '' }
    }
    const cachePath = await composeRemoteCachePath({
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
      const dropboxFile = await isDropboxShelfFile(options)
      const baiduFile = !dropboxFile && (await isBaiduShelfFile(options))
      const bytesUrl = dropboxFile
        ? await resolveDropboxDownloadUrl(options)
        : baiduFile
          ? await resolveBaiduDownloadUrl(options)
          : downloadUrl
      const requestOptions = dropboxFile
        ? dropboxResolvedOptions(options)
        : baiduFile
          ? baiduResolvedOptions(options)
          : options
      const downloaded = await withOneDriveAuth(requestOptions, (prepared) =>
        downloadGoogleDriveFile(bytesUrl, cachePath, prepared, progress, expectedSize),
      )
      invalidateAppCacheItems()
      return { cachePath, data: downloaded.data }
    })
  }

  /** Stored bookshelf size, then a caller-supplied length. Zero means the download should probe. */
  private async expectedRemoteSize(options?: FileUrlParserOptions) {
    if (options?.id) {
      const resource = await lookupBookshelfResource({ simpleId: options.id })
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
    return this.readLocalThroughVisitor(cached.cachePath, options)
  }
}
