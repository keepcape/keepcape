import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IInternalUrlBuilder } from '@foxycape/core/kernal/services/internalUrlBuilder/IInternalUrlBuilder'
import type { ILocale } from '@foxycape/core/kernal'
import type { IFileVisitor } from '@/fileVisitor'
import { getHostContext, hasHostContext, setHostContext } from '@/hostContext'
import type { BookshelfResourceLookup } from '@/reader/lookupBookshelfResource'
import { resetRemoteDownloadSessions } from '@/reader/remoteDownloadSession'
import { FileUrlParser, toArrayBuffer } from '../../src-capacitor/src/FileUrlParser'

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

const createParser = (httpGet: IHttpClient['get'], fileVisitor?: IFileVisitor) => {
  const httpClient = { get: httpGet } as IHttpClient
  const internalUrlBuilder = {
    getAbsoluteUrl: async (url: string) => url,
  } as IInternalUrlBuilder
  return new FileUrlParser(
    httpClient,
    internalUrlBuilder,
    createLocale(),
    [],
    undefined,
    fileVisitor,
    undefined,
    parserLookup(),
  )
}

describe('Capacitor FileUrlParser', () => {
  afterEach(() => {
    resetRemoteDownloadSessions()
    setHostContext(undefined as never)
  })

  it('reads a content URI through sized readFileChunk', async () => {
    const httpGet = vi.fn()
    const readFileChunk = vi.fn(async () => new TextEncoder().encode('epub-bytes'))
    const readFile = vi.fn()
    const fileVisitor = {
      readFile,
      readFileChunk,
      getFileLength: async () => 10,
    } as IFileVisitor

    const parser = createParser(httpGet, fileVisitor)
    const uri = 'content://com.android.providers.downloads.documents/document/msf:12'
    const result = await parser.parse(uri, {
      requireMaterializedFile: true,
      extension: '.epub',
    })

    expect(readFileChunk).toHaveBeenCalledWith(uri, 0, 10)
    expect(readFile).not.toHaveBeenCalled()
    expect(httpGet).not.toHaveBeenCalled()
    expect(new TextDecoder().decode(result.data)).toBe('epub-bytes')
  })

  it('throws when a native URI has no length', async () => {
    const httpGet = vi.fn()
    const fileVisitor = {
      readFile: vi.fn(),
      readFileChunk: vi.fn(),
      getFileLength: async () => 0,
    } as IFileVisitor

    const parser = createParser(httpGet, fileVisitor)
    await expect(
      parser.parse('content://com.android.providers.downloads.documents/document/msf:12', {
        requireMaterializedFile: true,
        extension: '.epub',
      }),
    ).rejects.toThrow('file not exists')
    expect(httpGet).not.toHaveBeenCalled()
  })

  it('returns the exclusive ArrayBuffer without slicing', () => {
    const bytes = new Uint8Array([1, 2, 3, 4])
    expect(toArrayBuffer(bytes)).toBe(bytes.buffer)
  })

  it('slices only when the view does not own the whole buffer', () => {
    const backing = new ArrayBuffer(8)
    const view = new Uint8Array(backing, 2, 3)
    view.set([9, 8, 7])
    const result = toArrayBuffer(view)
    expect(result).not.toBe(backing)
    expect(new Uint8Array(result)).toEqual(new Uint8Array([9, 8, 7]))
  })

  it('hands the exclusive buffer from readFileChunk to parse()', async () => {
    const httpGet = vi.fn()
    const bytes = new TextEncoder().encode('epub-bytes')
    const readFileChunk = vi.fn(async () => bytes)
    const readFile = vi.fn()
    const fileVisitor = {
      readFile,
      readFileChunk,
      getFileLength: async () => bytes.byteLength,
    } as IFileVisitor

    const parser = createParser(httpGet, fileVisitor)
    const result = await parser.parse(
      'content://com.android.providers.downloads.documents/document/msf:12',
      {
        requireMaterializedFile: true,
        extension: '.epub',
      },
    )

    expect(result.data).toBe(bytes.buffer)
    expect(readFile).not.toHaveBeenCalled()
    expect(httpGet).not.toHaveBeenCalled()
  })

  it('persists an official remote http file through the inherited downloadFile path', async () => {
    const httpGet = vi.fn()
    const downloadFile = vi.fn(async () => ({
      filePath: '/data/cache/books/simple-1.epub',
    }))
    const readFile = vi.fn(async () => new Blob(['cached-bytes']))
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => '/data/cache/',
      downloadFile,
      exists: async () => false,
      readFile,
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
            remoteResourceId: 'oss-9',
          }),
          getByResourceId: async () => undefined,
          update: async () => undefined,
        },
      },
      fileVisitor,
    } as never)

    const parser = createParser(httpGet, fileVisitor)
    const result = await parser.parse('https://cdn.example/book.epub', {
      requireMaterializedFile: true,
      extension: '.epub',
      id: 'simple-1',
    })

    expect(downloadFile).toHaveBeenCalledWith(
      'https://cdn.example/book.epub',
      '/data/cache/books/simple-1.epub',
      expect.objectContaining({ id: 'simple-1' }),
    )
    expect(readFile).toHaveBeenCalledWith('/data/cache/books/simple-1.epub')
    expect(httpGet).not.toHaveBeenCalled()
    expect(new TextDecoder().decode(result.data)).toBe('cached-bytes')
  })

  it('still fetches http URLs', async () => {
    const httpGet = vi.fn(async () => new TextEncoder().encode('remote').buffer)
    const fileVisitor = { readFile: vi.fn(), getFileLength: async () => 0 } as IFileVisitor

    const parser = createParser(httpGet, fileVisitor)
    const result = await parser.parse('https://example.com/book.epub', {
      requireMaterializedFile: true,
      extension: '.epub',
    })

    expect(httpGet).toHaveBeenCalled()
    expect(new TextDecoder().decode(result.data)).toBe('remote')
  })

  it('opens a content URI by reading the whole file into memory', async () => {
    const httpGet = vi.fn()
    const payload = new Uint8Array([1, 2, 3, 4])
    const readFile = vi.fn(async () => new Blob([payload]))
    const readFileChunk = vi.fn()
    const fileVisitor = {
      readFile,
      readFileChunk,
      getFileLength: async () => payload.byteLength,
    } as IFileVisitor

    const parser = createParser(httpGet, fileVisitor)
    const uri = 'content://com.android.providers.downloads.documents/document/msf:12'
    const result = await parser.parse(uri, {
      requireMaterializedFile: false,
      extension: '.epub',
    })

    const bytes = await result.byteSource?.read(1, 3)
    expect(Array.from(bytes ?? [])).toEqual([2, 3])
    expect(readFile).toHaveBeenCalledWith(uri)
    expect(readFileChunk).not.toHaveBeenCalled()
    expect(httpGet).not.toHaveBeenCalled()
    expect(result.data).toBeUndefined()
  })

  it('stores a bookshelf http file and reads the private copy into memory', async () => {
    const httpGet = vi.fn()
    const payload = new Uint8Array([1, 2, 3, 4])
    const downloadFile = vi.fn(async () => ({
      filePath: '/data/cache/books/simple-1.epub',
    }))
    const readFile = vi.fn(async () => new Blob([payload]))
    const readFileChunk = vi.fn()
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => '/data/cache/',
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

    const parser = createParser(httpGet, fileVisitor)
    const result = await parser.parse('https://cdn.example/book.epub', {
      requireMaterializedFile: false,
      extension: '.epub',
      id: 'simple-1',
    })

    expect(downloadFile).toHaveBeenCalledWith(
      'https://cdn.example/book.epub',
      '/data/cache/books/simple-1.epub',
      expect.objectContaining({ id: 'simple-1' }),
    )
    expect(httpGet).not.toHaveBeenCalled()
    const bytes = await result.byteSource?.read(1, 3)
    expect(Array.from(bytes ?? [])).toEqual([2, 3])
    expect(readFile).toHaveBeenCalledWith('/data/cache/books/simple-1.epub')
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
      getCacheDirectory: async () => '/data/cache/',
      downloadFile,
      exists: async () => false,
      readFile: vi.fn(),
      getFileLength: async () => 0,
    } as IFileVisitor

    const parser = createParser(httpGet, fileVisitor)
    const result = await parser.parse('https://example.com/book.epub', {
      requireMaterializedFile: false,
      extension: '.epub',
    })

    expect(downloadFile).not.toHaveBeenCalled()
    expect(httpGet).toHaveBeenCalled()
    const bytes = await result.byteSource?.read(0, payload.byteLength)
    expect(new TextDecoder().decode(bytes)).toBe('remote-bytes')
    expect(result.data).toBeUndefined()
  })

  it('re-downloads when the cached file is shorter than the bookshelf size', async () => {
    const httpGet = vi.fn()
    const downloadFile = vi.fn(async () => ({
      filePath: '/data/cache/books/simple-1.epub',
      data: new Blob(['cached-bytes']),
    }))
    const deleteFile = vi.fn(async () => undefined)
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => '/data/cache/',
      downloadFile,
      deleteFile,
      exists: async () => true,
      readFile: vi.fn(async () => new Blob(['cached-bytes'])),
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

    const parser = createParser(httpGet, fileVisitor)
    const result = await parser.parse('https://cdn.example/book.epub', {
      requireMaterializedFile: true,
      extension: '.epub',
      id: 'simple-1',
    })

    expect(deleteFile).toHaveBeenCalledWith('/data/cache/books/simple-1.epub')
    expect(downloadFile).toHaveBeenCalledWith(
      'https://cdn.example/book.epub',
      '/data/cache/books/simple-1.epub',
      expect.objectContaining({ id: 'simple-1', fileSize: 100 }),
    )
    expect(new TextDecoder().decode(result.data)).toBe('cached-bytes')
  })

  it('waits for an in-flight download instead of treating a partial file as cached', async () => {
    const httpGet = vi.fn()
    let release: (() => void) | undefined
    const downloadFile = vi.fn(
      () =>
        new Promise<{ filePath: string; data: Blob }>((resolve) => {
          release = () => {
            resolve({
              filePath: '/data/cache/books/simple-1.epub',
              data: new Blob(['cached-bytes']),
            })
          }
        }),
    )
    const fileVisitor = {
      supportFileSystem: () => true,
      getCacheDirectory: async () => '/data/cache/',
      downloadFile,
      deleteFile: vi.fn(async () => undefined),
      exists: async () => false,
      readFile: vi.fn(async () => new Blob(['cached-bytes'])),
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

    const parser = createParser(httpGet, fileVisitor)
    const openOptions = {
      requireMaterializedFile: true,
      extension: '.epub',
      id: 'simple-1',
    }
    const first = parser.parse('https://cdn.example/book.epub', openOptions)
    await vi.waitFor(() => {
      expect(downloadFile).toHaveBeenCalledTimes(1)
    })
    const second = parser.parse('https://cdn.example/book.epub', openOptions)
    await new Promise((resolve) => setTimeout(resolve, 0))
    release?.()
    const [firstResult, secondResult] = await Promise.all([first, second])

    expect(downloadFile).toHaveBeenCalledTimes(1)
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
      getCacheDirectory: async () => '/data/cache/',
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

    const parser = createParser(httpGet, fileVisitor)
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

  it('reports a missing local file without an HTTP request', async () => {
    const httpGet = vi.fn()
    const fileVisitor = {
      readFile: vi.fn(),
      getFileLength: async () => 0,
    } as IFileVisitor

    const parser = createParser(httpGet, fileVisitor)
    await expect(
      parser.parse('content://com.android.providers.downloads.documents/document/msf:12', {
        requireMaterializedFile: false,
        extension: '.epub',
      }),
    ).rejects.toThrow('This file no longer exists.')
    expect(httpGet).not.toHaveBeenCalled()
  })
})
