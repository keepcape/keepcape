import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IInternalUrlBuilder } from '@foxycape/core/kernal/services/internalUrlBuilder/IInternalUrlBuilder'
import type { ILocale } from '@foxycape/core/kernal'
import { dropboxShelfHandle } from '@/bookshelf/dropbox/dropbox'
import { googleDriveMediaUrl } from '@/bookshelf/google-drive/googleDrive'
import { oneDriveContentUrl } from '@/bookshelf/onedrive/oneDrive'
import { CacheEventNames } from '@/cache'
import type { IFileVisitor } from '@/fileVisitor'
import { getHostContext, hasHostContext, setHostContext } from '@/hostContext'
import { createBaiduNetdisk } from '@/bookshelf/baidu/baidu'
import { createDropboxNetdisk } from '@/bookshelf/dropbox/dropbox'
import { createNetdiskCredentials } from '@/netdisk/netdiskCredentials'
import type { BookshelfResourceLookup } from '@/reader/lookupBookshelfResource'
import { setCurrentUser, type User } from '../testUserSession'

const cacheBytesChanged = vi.hoisted(() => vi.fn())

import { createRemoteDownloadResolvers } from '@/bookshelf/remoteDownloadResolvers'
import { materialize } from '@foxycape/core/kernal/io/IByteSource'
import { createCacheVisitor, createSyncedBook, syncedFilePath } from '../testSyncFile'
import type { IFilePackageProvider } from '@/reader/IFilePackageProvider'
import { WebFileUrlParser } from '@/reader/WebFileUrlParser'
import { abortRemoteDownloads, resetRemoteDownloadSessions } from '@/cache/remoteDownloadSession'

const createLocale = (): ILocale => ({
  onLanguageChange: () => () => undefined,
  getText: (_key, defaultText) => defaultText,
  changeLanguage: async () => undefined,
  getCurrentLanguage: () => 'en-us',
  getSupportedLanguages: () => [],
  dispose: async () => undefined,
})

const parserLookup = (): BookshelfResourceLookup | undefined => {
  if (!hasHostContext()) {
    return undefined
  }
  const host = getHostContext()
  if (!host.storage || !host.owner) {
    return undefined
  }
  return { storage: host.storage, owner: host.owner }
}

const parserNetdiskDeps = () => {
  const host = hasHostContext() ? getHostContext() : undefined
  const credentials = createNetdiskCredentials({
    apiClient: host?.apiClient ?? ({ post: async () => ({ success: false }) } as never),
    storage: host?.storage ?? ({ kv: { get: async () => undefined, set: async () => undefined } } as never),
  })
  const device = host?.device ?? ({ getHostType: () => 'web' } as never)
  const locale = host?.locale ?? createLocale()
  const httpClient = { get: async () => undefined, post: async () => undefined } as never
  const worker = { computeMd5: async () => '' }
  const authorize = { authorize: async () => undefined } as never
  return {
    lookup: parserLookup(),
    device,
    locale,
    credentials,
    baidu: createBaiduNetdisk({ credentials, authorize, httpClient, device, locale, worker }),
    dropbox: createDropboxNetdisk({ credentials, authorize, httpClient, device, worker }),
  }
}

const createParser = (
  httpGet: IHttpClient['get'],
  resolveUrl?: (url: string) => Promise<string>,
  httpGetRange?: IHttpClient['getRange'],
  filePackages?: IFilePackageProvider,
  fileVisitor?: IFileVisitor,
) => {
  const httpClient = { get: httpGet, getRange: httpGetRange } as IHttpClient
  const internalUrlBuilder = {
    getAbsoluteUrl: async (url: string) => (resolveUrl ? resolveUrl(url) : url),
  } as IInternalUrlBuilder
  const lookup = parserLookup()
  return new WebFileUrlParser(
    httpClient,
    internalUrlBuilder,
    createLocale(),
    createRemoteDownloadResolvers(parserNetdiskDeps()),
    filePackages,
    fileVisitor,
    { emit: cacheBytesChanged },
    lookup,
  )
}

const netdiskCredentials = new Map<
  string,
  {
    platformName: string
    accessToken: string
    accessTokenExpiry: Date
    clientToken: string
    scopeType: 'netdisk'
  }
>()

describe('WebFileUrlParser', () => {
  afterEach(() => {
    netdiskCredentials.clear()
    resetRemoteDownloadSessions()
    setHostContext(undefined as never)
    setCurrentUser(undefined)
    cacheBytesChanged.mockClear()
  })

  it('reads content URIs through fileVisitor and never fetches them', async () => {
    const httpGet = vi.fn()
    const readFile = vi.fn(async () => new Blob(['azw3-bytes']))
    const fileVisitor = { readFile, getFileLength: async () => 10 } as IFileVisitor

    const parser = createParser(httpGet, undefined, undefined, undefined, fileVisitor)
    const result = await parser.parse(
      'content://com.android.fileexplorer.documents/document/primary:Download/book.azw3',
      { requireMaterializedFile: true, extension: '.azw3' },
    )

    expect(readFile).toHaveBeenCalledWith(
      'content://com.android.fileexplorer.documents/document/primary:Download/book.azw3',
    )
    expect(httpGet).not.toHaveBeenCalled()
    expect(new TextDecoder().decode(result.data)).toBe('azw3-bytes')
  })

  it('reads file URIs through fileVisitor and never fetches them', async () => {
    const httpGet = vi.fn()
    const readFile = vi.fn(async () => new Blob(['epub-bytes']))
    const fileVisitor = { readFile, getFileLength: async () => 10 } as IFileVisitor

    const parser = createParser(httpGet, undefined, undefined, undefined, fileVisitor)
    const result = await parser.parse('file:///data/user/0/com.keepcape.reader/cache/book.epub', {
      requireMaterializedFile: true,
      extension: '.epub',
    })

    expect(readFile).toHaveBeenCalledWith('file:///data/user/0/com.keepcape.reader/cache/book.epub')
    expect(httpGet).not.toHaveBeenCalled()
    expect(new TextDecoder().decode(result.data)).toBe('epub-bytes')
  })

  it('throws instead of fetching when a native URI cannot be read', async () => {
    const httpGet = vi.fn(async () => new ArrayBuffer(8))
    const fileVisitor = {
      readFile: async () => new Blob(),
      getFileLength: async () => 0,
    } as IFileVisitor

    const parser = createParser(httpGet, undefined, undefined, undefined, fileVisitor)
    await expect(
      parser.parse('content://com.android.providers.downloads.documents/document/msf:12', {
        requireMaterializedFile: true,
        extension: '.epub',
      }),
    ).rejects.toThrow('Unable to access the file')
    expect(httpGet).not.toHaveBeenCalled()
  })

  it('reads Windows drive paths through fileVisitor and never fetches them', async () => {
    const httpGet = vi.fn()
    const readFile = vi.fn(async () => new Blob(['epub-bytes']))
    const fileVisitor = { readFile, getFileLength: async () => 10 } as IFileVisitor

    const parser = createParser(httpGet, undefined, undefined, undefined, fileVisitor)
    const result = await parser.parse('H:\\BaiduNetdiskWorkspace\\test\\epub\\book.epub', {
      requireMaterializedFile: true,
      extension: '.epub',
    })

    expect(readFile).toHaveBeenCalledWith('H:\\BaiduNetdiskWorkspace\\test\\epub\\book.epub')
    expect(httpGet).not.toHaveBeenCalled()
    expect(new TextDecoder().decode(result.data)).toBe('epub-bytes')
  })

  it('falls back to the synced file when a native URI cannot be read', async () => {
    const httpGet = vi.fn()
    const book = await createSyncedBook()
    const { visitor, stored } = createCacheVisitor()

    const parser = createParser(httpGet, undefined, undefined, book.filePackages, visitor)
    const result = await parser.parse(
      'content://com.android.providers.downloads.documents/document/msf:12',
      { requireMaterializedFile: true, extension: '.epub', id: 'simple-1' },
    )

    expect(book.download).toHaveBeenCalledWith(syncedFilePath)
    expect(stored.has('cache/books/simple-1.epub')).toBe(true)
    expect(httpGet).not.toHaveBeenCalled()
    expect(new TextDecoder().decode(result.data)).toBe('cloud-bytes')
  })

  it('keeps the local error when the book has no synced file', async () => {
    const book = await createSyncedBook('cloud-bytes', { filePath: undefined })
    const { visitor } = createCacheVisitor()
    const parser = createParser(vi.fn(), undefined, undefined, book.filePackages, visitor)

    await expect(
      parser.parse('content://docs/missing', { requireMaterializedFile: true, id: 'simple-1' }),
    ).rejects.toThrow('Unable to access the file')
    expect(book.download).not.toHaveBeenCalled()
  })

  it('downloads a synced file into the cache once and then reads the cache', async () => {
    const httpGet = vi.fn()
    const book = await createSyncedBook()
    const { visitor, saveFile } = createCacheVisitor()
    const parser = createParser(httpGet, undefined, undefined, book.filePackages, visitor)
    const filePackage = await book.filePackages.get('simple-1')

    const first = await parser.parse(filePackage, { requireMaterializedFile: false })
    const second = await parser.parse(filePackage, { requireMaterializedFile: true })

    expect(saveFile).toHaveBeenCalledWith(expect.any(Blob), 'books/simple-1.epub', { opfs: true })
    expect(book.download).toHaveBeenCalledTimes(1)
    expect(httpGet).not.toHaveBeenCalled()
    expect(cacheBytesChanged).toHaveBeenCalledTimes(1)
    expect(cacheBytesChanged).toHaveBeenCalledWith(CacheEventNames.BytesChanged)
    expect(new TextDecoder().decode(await materialize(first.byteSource!))).toBe('cloud-bytes')
    expect(new TextDecoder().decode(second.data)).toBe('cloud-bytes')
  })

  it('replaces an incomplete cached copy of a synced file', async () => {
    const book = await createSyncedBook()
    const { visitor, stored } = createCacheVisitor()
    stored.set('cache/books/simple-1.epub', new Blob(['clo']))
    const parser = createParser(vi.fn(), undefined, undefined, book.filePackages, visitor)

    const result = await parser.parse(await book.filePackages.get('simple-1'), {
      requireMaterializedFile: true,
    })

    expect(new TextDecoder().decode(result.data)).toBe('cloud-bytes')
    expect(stored.get('cache/books/simple-1.epub')?.size).toBe(11)
  })

  it('shares one synced download between concurrent opens', async () => {
    const book = await createSyncedBook()
    const { visitor } = createCacheVisitor()
    const parser = createParser(vi.fn(), undefined, undefined, book.filePackages, visitor)
    const filePackage = await book.filePackages.get('simple-1')
    const progress = vi.fn(async () => undefined)

    await Promise.all([
      parser.parse(filePackage, { requireMaterializedFile: true }),
      parser.parse(filePackage, { requireMaterializedFile: true, fileDownloadingCallback: progress }),
    ])

    expect(book.download).toHaveBeenCalledTimes(1)
    expect(progress).toHaveBeenCalledWith(11, 11, true)
  })

  it('aborts a synced download when the cache is cleared', async () => {
    const book = await createSyncedBook()
    book.download.mockReturnValueOnce(new Promise(() => undefined))
    const { visitor, saveFile } = createCacheVisitor()
    const parser = createParser(vi.fn(), undefined, undefined, book.filePackages, visitor)

    const pending = parser.parse(await book.filePackages.get('simple-1'))
    await vi.waitFor(() => expect(book.download).toHaveBeenCalled())
    abortRemoteDownloads()

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(saveFile).not.toHaveBeenCalled()
  })

  it('opens a synced file from memory when it cannot be cached', async () => {
    const book = await createSyncedBook()
    const filePackage = await book.filePackages.get('simple-1')
    const failing = createCacheVisitor()
    failing.saveFile.mockRejectedValueOnce(new Error('disk full'))

    for (const visitor of [undefined, failing.visitor]) {
      const parser = createParser(vi.fn(), undefined, undefined, book.filePackages, visitor)
      const result = await parser.parse(filePackage, { requireMaterializedFile: false })
      expect(new TextDecoder().decode(await materialize(result.byteSource!))).toBe('cloud-bytes')
    }
    expect(cacheBytesChanged).not.toHaveBeenCalled()
  })

  it('loads synced HTML bytes up front', async () => {
    const book = await createSyncedBook('<p>hi</p>', { extension: '.html' })
    const { visitor } = createCacheVisitor()
    const parser = createParser(vi.fn(), undefined, undefined, book.filePackages, visitor)

    const result = await parser.parse(await book.filePackages.get('simple-1'), {
      requireMaterializedFile: false,
    })

    expect(new TextDecoder().decode(result.data)).toBe('<p>hi</p>')
  })

  it('reads an existing private-directory path without downloading the site url', async () => {
    const httpGet = vi.fn()
    const downloadFile = vi.fn()
    const payload = new TextEncoder().encode('full-book')
    const readFile = vi.fn(async () => new Blob([payload]))
    const exists = vi.fn(async (path: string) => path === '77931.epub')
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => 'cache/',
      downloadFile,
      exists,
      readFile,
      getFileLength: async (path: string) => (path === '77931.epub' ? payload.byteLength : 0),
    } as IFileVisitor
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => ({
            id: 1,
            simpleId: 'f5007bd32bd93946190f159c77f2f615',
          }),
        },
      },
      fileVisitor,
    } as never)

    const parser = createParser(
      httpGet,
      async (url) => new URL(url, 'http://localhost:5173/').toString(),
      undefined,
      undefined,
      fileVisitor,
    )
    const result = await parser.parse('77931.epub', {
      requireMaterializedFile: false,
      extension: '.epub',
      id: 'f5007bd32bd93946190f159c77f2f615',
    })

    expect(exists).toHaveBeenCalledWith('77931.epub')
    expect(downloadFile).not.toHaveBeenCalled()
    expect(httpGet).not.toHaveBeenCalled()
    expect(readFile).toHaveBeenCalledWith('77931.epub')
    const bytes = await result.byteSource?.read(0, payload.byteLength)
    expect(new TextDecoder().decode(bytes)).toBe('full-book')
    expect(result.data).toBeUndefined()
  })

  it('still fetches http URLs', async () => {
    const httpGet = vi.fn(async () => new TextEncoder().encode('remote').buffer)
    const fileVisitor = { readFile: vi.fn(), getFileLength: async () => 0 } as IFileVisitor

    const parser = createParser(httpGet, undefined, undefined, undefined, fileVisitor)
    const result = await parser.parse('https://example.com/book.epub', {
      requireMaterializedFile: true,
      extension: '.epub',
    })

    expect(httpGet).toHaveBeenCalledWith(
      'https://example.com/book.epub',
      expect.objectContaining({ responseType: 'arraybuffer' }),
    )
    expect(new TextDecoder().decode(result.data)).toBe('remote')
  })

  it('fetches an OPDS book through the CORS proxy', async () => {
    const httpGet = vi.fn(async () => new TextEncoder().encode('opds-book').buffer)
    const fileVisitor = {
      supportFileSystem: () => false,
      readFile: vi.fn(),
      getFileLength: async () => 0,
    } as IFileVisitor
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => ({
            simpleId: 'simple-opds',
            from: 'opds',
          }),
        },
      },
      fileVisitor,
    } as never)

    const parser = createParser(httpGet, undefined, undefined, undefined, fileVisitor)
    const result = await parser.parse('https://www.gutenberg.org/ebooks/2641.epub3.images', {
      requireMaterializedFile: true,
      extension: '.epub',
      id: 'simple-opds',
    })

    expect(httpGet).toHaveBeenCalledWith(
      'https://www.gutenberg.org/ebooks/2641.epub3.images',
      expect.objectContaining({ responseType: 'arraybuffer', requireCORSProxy: true }),
    )
    expect(new TextDecoder().decode(result.data)).toBe('opds-book')
  })

  it('downloads a cached OPDS book through the CORS proxy', async () => {
    const httpGet = vi.fn()
    const downloadFile = vi.fn(async () => ({
      filePath: 'cache/books/simple-opds.epub',
      data: new Blob(['opds-bytes']),
    }))
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => 'cache/',
      downloadFile,
      exists: async () => false,
      readFile: vi.fn(async () => new Blob([new Uint8Array([1, 2])])),
      getFileLength: async () => 2,
    } as IFileVisitor
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => ({
            simpleId: 'simple-opds',
            from: 'opds',
          }),
        },
      },
      fileVisitor,
    } as never)

    const parser = createParser(httpGet, undefined, undefined, undefined, fileVisitor)
    await parser.parse('https://www.gutenberg.org/ebooks/2641.epub3.images', {
      requireMaterializedFile: false,
      extension: '.epub',
      id: 'simple-opds',
    })

    expect(downloadFile).toHaveBeenCalledWith(
      'https://www.gutenberg.org/ebooks/2641.epub3.images',
      'cache/books/simple-opds.epub',
      expect.objectContaining({ requireCORSProxy: true }),
    )
    expect(httpGet).not.toHaveBeenCalled()
  })

  it('stores a bookshelf http file and reads the private copy into memory', async () => {
    const httpGet = vi.fn()
    const payload = new Uint8Array([1, 2, 3, 4])
    const downloadFile = vi.fn(async () => ({
      filePath: 'cache/books/simple-1.epub',
      data: new Blob(['cached-bytes']),
    }))
    const readFile = vi.fn(async () => new Blob([payload]))
    const readFileChunk = vi.fn()
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => 'cache/',
      downloadFile,
      exists: async () => false,
      readFile,
      readFileChunk,
      getFileLength: async () => payload.byteLength,
    } as IFileVisitor
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => ({
            id: 1,
            simpleId: 'simple-1',
          }),
        },
      },
      fileVisitor,
    } as never)

    const parser = createParser(httpGet, undefined, undefined, undefined, fileVisitor)
    const result = await parser.parse('https://cdn.example/book.epub', {
      requireMaterializedFile: false,
      extension: '.epub',
      id: 'simple-1',
    })

    expect(downloadFile).toHaveBeenCalledWith(
      'https://cdn.example/book.epub',
      'cache/books/simple-1.epub',
      expect.objectContaining({ id: 'simple-1' }),
    )
    expect(httpGet).not.toHaveBeenCalled()
    expect(cacheBytesChanged).toHaveBeenCalledTimes(1)
    expect(cacheBytesChanged).toHaveBeenCalledWith(CacheEventNames.BytesChanged)
    const bytes = await result.byteSource?.read(1, 3)
    expect(Array.from(bytes ?? [])).toEqual([2, 3])
    expect(readFile).toHaveBeenCalledWith('cache/books/simple-1.epub')
    expect(readFileChunk).not.toHaveBeenCalled()
    expect(result.data).toBeUndefined()
  })

  it('reads an existing bookshelf http copy into memory without downloading again', async () => {
    const httpGet = vi.fn()
    const payload = new Uint8Array([1, 2, 3, 4])
    const downloadFile = vi.fn()
    const readFile = vi.fn(async () => new Blob([payload]))
    const readFileChunk = vi.fn()
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => 'cache/',
      downloadFile,
      exists: async () => true,
      readFile,
      readFileChunk,
      getFileLength: async () => payload.byteLength,
    } as IFileVisitor
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => ({
            id: 1,
            simpleId: 'simple-1',
          }),
        },
      },
      fileVisitor,
    } as never)

    const parser = createParser(httpGet, undefined, undefined, undefined, fileVisitor)
    const result = await parser.parse('https://cdn.example/book.epub', {
      requireMaterializedFile: false,
      extension: '.epub',
      id: 'simple-1',
    })

    expect(downloadFile).not.toHaveBeenCalled()
    expect(httpGet).not.toHaveBeenCalled()
    expect(cacheBytesChanged).not.toHaveBeenCalled()
    const bytes = await result.byteSource?.read(0, 2)
    expect(Array.from(bytes ?? [])).toEqual([1, 2])
    expect(readFile).toHaveBeenCalledWith('cache/books/simple-1.epub')
    expect(readFileChunk).not.toHaveBeenCalled()
    expect(result.data).toBeUndefined()
  })

  it('fully downloads a direct http open into memory without saving', async () => {
    const payload = new TextEncoder().encode('remote-bytes')
    const buffer = payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength)
    const httpGet = vi.fn(async () => buffer)
    const downloadFile = vi.fn()
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => 'cache/',
      downloadFile,
      exists: async () => false,
      readFile: vi.fn(),
      getFileLength: async () => 0,
    } as IFileVisitor

    const parser = createParser(httpGet, undefined, undefined, undefined, fileVisitor)
    const result = await parser.parse('https://example.com/book.epub', {
      requireMaterializedFile: false,
      extension: '.epub',
    })

    expect(downloadFile).not.toHaveBeenCalled()
    expect(httpGet).toHaveBeenCalledWith(
      'https://example.com/book.epub',
      expect.objectContaining({ responseType: 'arraybuffer' }),
    )
    const bytes = await result.byteSource?.read(0, payload.byteLength)
    expect(new TextDecoder().decode(bytes)).toBe('remote-bytes')
    expect(result.data).toBeUndefined()
  })

  it('re-downloads when the cached file is shorter than the bookshelf size', async () => {
    const httpGet = vi.fn()
    const downloadFile = vi.fn(async () => ({
      filePath: 'cache/books/simple-1.epub',
      data: new Blob(['cached-bytes']),
    }))
    const deleteFile = vi.fn(async () => undefined)
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => 'cache/',
      downloadFile,
      deleteFile,
      exists: async () => true,
      readFile: vi.fn(),
      getFileLength: async () => 4,
    } as IFileVisitor
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => ({
            id: 1,
            simpleId: 'simple-1',
            size: 100,
          }),
        },
      },
      fileVisitor,
    } as never)

    const parser = createParser(httpGet, undefined, undefined, undefined, fileVisitor)
    const result = await parser.parse('https://cdn.example/book.epub', {
      requireMaterializedFile: true,
      extension: '.epub',
      id: 'simple-1',
    })

    expect(deleteFile).toHaveBeenCalledWith('cache/books/simple-1.epub')
    expect(downloadFile).toHaveBeenCalledWith(
      'https://cdn.example/book.epub',
      'cache/books/simple-1.epub',
      expect.objectContaining({ id: 'simple-1', fileSize: 100 }),
    )
    expect(new TextDecoder().decode(result.data)).toBe('cached-bytes')
  })

  it('waits for an in-flight download instead of treating a partial file as cached', async () => {
    const httpGet = vi.fn()
    let release: (() => void) | undefined
    const downloadFile = vi.fn(
      (
        _url: string,
        _path: string,
        options?: {
          fileDownloadingCallback?: (total: number, received: number, done: boolean) => void
        },
      ) =>
        new Promise<{ filePath: string; data: Blob }>((resolve) => {
          release = () => {
            void options?.fileDownloadingCallback?.(12, 12, true)
            resolve({
              filePath: 'cache/books/simple-1.epub',
              data: new Blob(['cached-bytes']),
            })
          }
        }),
    )
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => 'cache/',
      downloadFile,
      deleteFile: vi.fn(async () => undefined),
      exists: async () => false,
      readFile: vi.fn(),
      getFileLength: async () => 0,
    } as IFileVisitor
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => ({
            id: 1,
            simpleId: 'simple-1',
            size: 12,
          }),
        },
      },
      fileVisitor,
    } as never)

    const parser = createParser(httpGet, undefined, undefined, undefined, fileVisitor)
    const openOptions = {
      requireMaterializedFile: true,
      extension: '.epub',
      id: 'simple-1',
    }
    const progress = vi.fn()
    const first = parser.parse('https://cdn.example/book.epub', openOptions)
    await vi.waitFor(() => {
      expect(downloadFile).toHaveBeenCalledTimes(1)
    })
    const second = parser.parse('https://cdn.example/book.epub', {
      ...openOptions,
      fileDownloadingCallback: progress,
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    release?.()
    const [firstResult, secondResult] = await Promise.all([first, second])

    expect(downloadFile).toHaveBeenCalledTimes(1)
    expect(progress).toHaveBeenCalledWith(12, 12, true)
    expect(new TextDecoder().decode(firstResult.data)).toBe('cached-bytes')
    expect(new TextDecoder().decode(secondResult.data)).toBe('cached-bytes')
  })

  it('does not keep a failed download as a cache hit', async () => {
    const httpGet = vi.fn()
    const downloadFile = vi.fn(async () => {
      throw new Error('network down')
    })
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => 'cache/',
      downloadFile,
      deleteFile: vi.fn(async () => undefined),
      exists: async () => false,
      readFile: vi.fn(),
      getFileLength: async () => 0,
    } as IFileVisitor
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => ({
            id: 1,
            simpleId: 'simple-1',
            size: 100,
          }),
        },
      },
      fileVisitor,
    } as never)

    const parser = createParser(httpGet, undefined, undefined, undefined, fileVisitor)
    const openOptions = {
      requireMaterializedFile: true,
      extension: '.epub',
      id: 'simple-1',
    }
    await expect(parser.parse('https://cdn.example/book.epub', openOptions)).rejects.toThrow(
      'network down',
    )
    await expect(parser.parse('https://cdn.example/book.epub', openOptions)).rejects.toThrow(
      'network down',
    )
    expect(downloadFile).toHaveBeenCalledTimes(2)
  })

  it('downloads a Google Drive shelf file once and then reads the cache', async () => {
    const httpGet = vi.fn()
    const payload = new Uint8Array([1, 2, 3, 4])
    let stored = false
    const downloadFile = vi.fn(async () => {
      stored = true
      return { filePath: 'cache/books/simple-1.epub', data: new Blob([payload]) }
    })
    signInNetdisk('google', 'google-token')
    const host = netdiskHost('googledrive', downloadFile, () => stored, payload)
    setHostContext(host as never)

    const parser = createParser(httpGet, undefined, undefined, undefined, host.fileVisitor)
    const openOptions = {
      requireMaterializedFile: false,
      extension: '.epub',
      id: 'simple-1',
    }
    const first = await parser.parse(googleDriveMediaUrl('file-1'), openOptions)

    expect(downloadFile).toHaveBeenCalledWith(
      googleDriveMediaUrl('file-1'),
      'cache/books/simple-1.epub',
      expect.objectContaining({
        id: 'simple-1',
        authorizationKey: 'Authorization',
        authorizationValue: 'Bearer google-token',
      }),
    )
    expect(httpGet).not.toHaveBeenCalled()
    expect(Array.from((await first.byteSource?.read(0, 2)) ?? [])).toEqual([1, 2])

    downloadFile.mockClear()
    const second = await parser.parse(googleDriveMediaUrl('file-1'), openOptions)
    expect(downloadFile).not.toHaveBeenCalled()
    expect(httpGet).not.toHaveBeenCalled()
    expect(Array.from((await second.byteSource?.read(0, 2)) ?? [])).toEqual([1, 2])
  })

  it('downloads a OneDrive shelf file once and then reads the cache', async () => {
    const httpGet = vi.fn()
    const payload = new Uint8Array([5, 6, 7, 8])
    let stored = false
    const downloadFile = vi.fn(async () => {
      stored = true
      return { filePath: 'cache/books/simple-1.epub', data: new Blob([payload]) }
    })
    signInNetdisk('microsoft', 'onedrive-token')
    const host = netdiskHost('onedrive', downloadFile, () => stored, payload)
    setHostContext(host as never)

    const parser = createParser(httpGet, undefined, undefined, undefined, host.fileVisitor)
    const openOptions = {
      requireMaterializedFile: false,
      extension: '.epub',
      id: 'simple-1',
    }
    await parser.parse(oneDriveContentUrl('file-1'), openOptions)

    expect(downloadFile).toHaveBeenCalledWith(
      oneDriveContentUrl('file-1'),
      'cache/books/simple-1.epub',
      expect.objectContaining({
        id: 'simple-1',
        authorizationKey: 'Authorization',
        authorizationValue: 'Bearer onedrive-token',
      }),
    )
    expect(httpGet).not.toHaveBeenCalled()

    downloadFile.mockClear()
    await parser.parse(oneDriveContentUrl('file-1'), openOptions)
    expect(downloadFile).not.toHaveBeenCalled()
    expect(httpGet).not.toHaveBeenCalled()
  })

  it('downloads a Dropbox shelf file from the temporary link and then reads the cache', async () => {
    const httpGet = vi.fn()
    const payload = new Uint8Array([9, 8, 7, 6])
    const contentUrl = 'https://content.dropboxapi.com/book.epub'
    let stored = false
    const downloadFile = vi.fn(async () => {
      stored = true
      return { filePath: 'cache/books/simple-1.epub', data: new Blob([payload]) }
    })
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ link: contentUrl }),
    } as Response)
    signInNetdisk('dropbox', 'dropbox-token')
    const host = netdiskHost('dropbox', downloadFile, () => stored, payload, 'book-1')
    setHostContext(host as never)

    try {
      const parser = createParser(httpGet, undefined, undefined, undefined, host.fileVisitor)
      const openOptions = {
        requireMaterializedFile: false,
        extension: '.epub',
        id: 'simple-1',
      }
      await parser.parse(dropboxShelfHandle('book-1'), openOptions)

      expect(downloadFile).toHaveBeenCalledWith(
        contentUrl,
        'cache/books/simple-1.epub',
        expect.objectContaining({ id: '' }),
      )
      expect(String(downloadFile.mock.calls[0]?.[0])).not.toContain('get_temporary_link')
      expect(httpGet).not.toHaveBeenCalled()
      expect(fetchMock).toHaveBeenCalledTimes(1)

      downloadFile.mockClear()
      fetchMock.mockClear()
      await parser.parse(dropboxShelfHandle('book-1'), openOptions)
      expect(downloadFile).not.toHaveBeenCalled()
      expect(fetchMock).not.toHaveBeenCalled()
      expect(httpGet).not.toHaveBeenCalled()
    } finally {
      fetchMock.mockRestore()
    }
  })

  it('reads a bookshelf http file by range during cover extract', async () => {
    const payload = new Uint8Array([1, 2, 3, 4])
    const httpGet = vi.fn()
    const downloadFile = vi.fn()
    const getRange = vi.fn(async (_url: string, range: { start: number; end: number }) => ({
      data: payload.slice(range.start, range.end),
      status: 206,
      partial: true,
      totalSize: payload.byteLength,
    }))
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => 'cache/',
      downloadFile,
      exists: async () => false,
      readFile: vi.fn(),
      getFileLength: async () => 0,
    } as IFileVisitor
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => ({
            id: 1,
            simpleId: 'simple-1',
            size: payload.byteLength,
          }),
        },
      },
      fileVisitor,
    } as never)

    const parser = createParser(httpGet, undefined, getRange, undefined, fileVisitor)
    const result = await parser.parse('https://cdn.example/book.epub', {
      requireMaterializedFile: false,
      preferRemoteRange: true,
      extension: '.epub',
      id: 'simple-1',
    })

    expect(downloadFile).not.toHaveBeenCalled()
    expect(httpGet).not.toHaveBeenCalled()
    expect(getRange).toHaveBeenCalled()
    expect(Array.from((await result.byteSource?.read(1, 3)) ?? [])).toEqual([2, 3])
  })

  it('keeps an incomplete cache and still range-reads during cover extract', async () => {
    const payload = new Uint8Array([1, 2, 3, 4])
    const httpGet = vi.fn()
    const downloadFile = vi.fn()
    const deleteFile = vi.fn()
    const getRange = vi.fn(async (_url: string, range: { start: number; end: number }) => ({
      data: payload.slice(range.start, range.end),
      status: 206,
      partial: true,
      totalSize: payload.byteLength,
    }))
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => 'cache/',
      downloadFile,
      deleteFile,
      exists: async () => true,
      readFile: vi.fn(),
      getFileLength: async () => 4,
    } as IFileVisitor
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => ({
            id: 1,
            simpleId: 'simple-1',
            size: 100,
          }),
        },
      },
      fileVisitor,
    } as never)

    const parser = createParser(httpGet, undefined, getRange, undefined, fileVisitor)
    await parser.parse('https://cdn.example/book.epub', {
      requireMaterializedFile: false,
      preferRemoteRange: true,
      extension: '.epub',
      id: 'simple-1',
    })

    expect(deleteFile).not.toHaveBeenCalled()
    expect(downloadFile).not.toHaveBeenCalled()
    expect(getRange).toHaveBeenCalled()
  })

  it('stores the whole file when cover extract cannot use ranges', async () => {
    const payload = new Uint8Array([1, 2, 3, 4])
    const httpGet = vi.fn()
    const downloadFile = vi.fn(async () => ({
      filePath: 'cache/books/simple-1.epub',
      data: new Blob([payload]),
    }))
    const getRange = vi.fn(async () => ({
      data: payload,
      status: 200,
      partial: false,
    }))
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => 'cache/',
      downloadFile,
      exists: async () => false,
      readFile: vi.fn(async () => new Blob([payload])),
      getFileLength: async () => payload.byteLength,
    } as IFileVisitor
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => ({
            id: 1,
            simpleId: 'simple-1',
            size: payload.byteLength,
          }),
        },
      },
      fileVisitor,
    } as never)

    const parser = createParser(httpGet, undefined, getRange, undefined, fileVisitor)
    const result = await parser.parse('https://cdn.example/book.epub', {
      requireMaterializedFile: false,
      preferRemoteRange: true,
      extension: '.epub',
      id: 'simple-1',
    })

    expect(getRange).toHaveBeenCalled()
    expect(downloadFile).toHaveBeenCalledWith(
      'https://cdn.example/book.epub',
      'cache/books/simple-1.epub',
      expect.objectContaining({ id: 'simple-1' }),
    )
    expect(httpGet).not.toHaveBeenCalled()
    expect(Array.from((await result.byteSource?.read(0, 2)) ?? [])).toEqual([1, 2])
  })

  it('still caches a materialized cover extract', async () => {
    const httpGet = vi.fn()
    const downloadFile = vi.fn(async () => ({
      filePath: 'cache/books/simple-1.mobi',
      data: new Blob(['cached-bytes']),
    }))
    const getRange = vi.fn()
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => 'cache/',
      downloadFile,
      exists: async () => false,
      readFile: vi.fn(),
      getFileLength: async () => 0,
    } as IFileVisitor
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => ({
            id: 1,
            simpleId: 'simple-1',
          }),
        },
      },
      fileVisitor,
    } as never)

    const parser = createParser(httpGet, undefined, getRange, undefined, fileVisitor)
    const result = await parser.parse('https://cdn.example/book.mobi', {
      requireMaterializedFile: true,
      preferRemoteRange: true,
      extension: '.mobi',
      id: 'simple-1',
    })

    expect(getRange).not.toHaveBeenCalled()
    expect(downloadFile).toHaveBeenCalledWith(
      'https://cdn.example/book.mobi',
      'cache/books/simple-1.mobi',
      expect.objectContaining({ id: 'simple-1' }),
    )
    expect(new TextDecoder().decode(result.data)).toBe('cached-bytes')
  })

  it('reads a complete cached copy during cover extract without network access', async () => {
    const payload = new Uint8Array([1, 2, 3, 4])
    const httpGet = vi.fn()
    const downloadFile = vi.fn()
    const getRange = vi.fn()
    const readFile = vi.fn(async () => new Blob([payload]))
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => 'cache/',
      downloadFile,
      exists: async () => true,
      readFile,
      getFileLength: async () => payload.byteLength,
    } as IFileVisitor
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => ({
            id: 1,
            simpleId: 'simple-1',
            size: payload.byteLength,
          }),
        },
      },
      fileVisitor,
    } as never)

    const parser = createParser(httpGet, undefined, getRange, undefined, fileVisitor)
    const result = await parser.parse('https://cdn.example/book.epub', {
      requireMaterializedFile: false,
      preferRemoteRange: true,
      extension: '.epub',
      id: 'simple-1',
    })

    expect(downloadFile).not.toHaveBeenCalled()
    expect(getRange).not.toHaveBeenCalled()
    expect(httpGet).not.toHaveBeenCalled()
    expect(readFile).toHaveBeenCalledWith('cache/books/simple-1.epub')
    expect(Array.from((await result.byteSource?.read(0, 2)) ?? [])).toEqual([1, 2])
  })

  it('caches an OPDS cover extract when the proxy cannot serve ranges', async () => {
    const httpGet = vi.fn()
    const downloadFile = vi.fn(async () => ({
      filePath: 'cache/books/simple-opds.epub',
      data: new Blob(['opds-bytes']),
    }))
    const getRange = vi.fn(async () => ({
      data: new Uint8Array(),
      status: 200,
      partial: false,
    }))
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => 'cache/',
      downloadFile,
      exists: async () => false,
      readFile: vi.fn(async () => new Blob([new Uint8Array([1, 2])])),
      getFileLength: async () => 2,
    } as IFileVisitor
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => ({
            simpleId: 'simple-opds',
            from: 'opds',
          }),
        },
      },
      fileVisitor,
    } as never)

    const parser = createParser(httpGet, undefined, getRange, undefined, fileVisitor)
    await parser.parse('https://www.gutenberg.org/ebooks/2641.epub3.images', {
      requireMaterializedFile: false,
      preferRemoteRange: true,
      extension: '.epub',
      id: 'simple-opds',
    })

    expect(getRange).toHaveBeenCalled()
    expect(downloadFile).toHaveBeenCalledWith(
      'https://www.gutenberg.org/ebooks/2641.epub3.images',
      'cache/books/simple-opds.epub',
      expect.objectContaining({ requireCORSProxy: true }),
    )
  })
})

const signInNetdisk = (platformName: string, accessToken: string) => {
  const expiry = new Date(Date.now() + 3_600_000)
  const key = platformName.trim().toLowerCase()
  netdiskCredentials.set(key, {
    platformName: key,
    accessToken,
    accessTokenExpiry: expiry,
    clientToken: `${key}-client`,
    scopeType: 'netdisk',
  })
  setCurrentUser({
    oauths: [
      {
        accessToken,
        accessTokenExpiry: expiry,
        platformName,
        scopeType: 'netdisk',
      },
    ],
  } as User)
}

const netdiskHost = (
  from: string,
  downloadFile: ReturnType<typeof vi.fn>,
  isStored: () => boolean,
  payload: Uint8Array,
  customFileId = 'file-1',
) => ({
  account: {
    getOwnerId: async () => 'user-a',
    getUser: async () => undefined,
  },
  owner: { getOwnerId: async () => 'user-a' },
  device: { getHostType: () => 'web' },
  locale: createLocale(),
  storage: {
    kv: {
      get: async (_table: string, key: string) => netdiskCredentials.get(key),
      find: async () => undefined,
      filter: async () => [],
      getAll: async () => new Map(),
      set: async () => undefined,
      count: async () => 0,
      delete: async () => undefined,
      dropTable: async () => undefined,
      getTableNames: async () => [],
    },
    resource: {
      getBySimpleId: async () => ({
        id: 1,
        simpleId: 'simple-1',
        from,
        customFileId,
      }),
    },
  },
  fileVisitor: {
    supportFileSystem: () => true,
    getCacheDirectory: async () => 'cache/',
    downloadFile,
    exists: async () => isStored(),
    readFile: async () => new Blob([payload]),
    readFileChunk: vi.fn(),
    getFileLength: async () => payload.byteLength,
  } as IFileVisitor,
})
