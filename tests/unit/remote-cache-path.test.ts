import { afterEach, describe, expect, it } from 'vitest'
import { setHostContext } from '@/hostContext'
import {
  composeRemoteCachePath,
  isCacheBookPath,
  isLibraryBookPath,
  joinRemoteCachePath,
  placeInCache,
  remoteCacheFileName,
} from '@/reader/remoteCachePath'

describe('remoteCachePath', () => {
  afterEach(() => {
    setHostContext(undefined as never)
  })

  it('joins a cache directory and file name', () => {
    expect(joinRemoteCachePath('', 'simple-1.epub')).toBe('simple-1.epub')
    expect(joinRemoteCachePath('cache/', 'simple-1.epub')).toBe('cache/simple-1.epub')
    expect(joinRemoteCachePath('C:\\cache\\', 'simple-1.epub')).toBe('C:\\cache\\simple-1.epub')
    expect(joinRemoteCachePath('cache', 'simple-1.epub')).toBe('cache/simple-1.epub')
  })

  it('uses simpleId and lowercases the file name', () => {
    expect(
      remoteCacheFileName({
        simpleId: 'Simple-1',
        extension: '.EPUB',
      }),
    ).toBe('simple-1.epub')
    expect(remoteCacheFileName({ simpleId: 'sha-1', extension: '.pdf' })).toBe('sha-1.pdf')
    expect(remoteCacheFileName({ fallbackName: 'Book.EPUB' })).toBe('book.epub')
    expect(remoteCacheFileName({ simpleId: 'googledrive:File/1', extension: '.PDF' })).toBe(
      'googledrive_file_1.pdf',
    )
  })

  it('uses the host cache directory when composing a path', async () => {
    setHostContext({
      fileVisitor: { getCacheDirectory: async () => 'cache/' },
    } as never)
    await expect(
      composeRemoteCachePath({ simpleId: 'simple-1', extension: '.epub' }),
    ).resolves.toBe('cache/books/simple-1.epub')
  })

  it('keeps a relative path when the cache root is empty and leaves absolute paths alone', () => {
    expect(placeInCache('', 'fulltext-translate')).toBe('fulltext-translate')
    expect(placeInCache('cache/', 'fulltext-translate')).toBe('cache/fulltext-translate')
    expect(placeInCache('cache/', 'cache/books/a.epub')).toBe('cache/books/a.epub')
    expect(placeInCache('C:\\cache\\', 'D:\\books\\a.epub')).toBe('D:\\books\\a.epub')
  })

  it('moves a legacy root file into the books directory', async () => {
    const moved: Array<{ from: string; to: string }> = []
    const present = new Set(['cache/simple-1.epub', 'cache/simple-1.epub.part'])
    setHostContext({
      fileVisitor: {
        getCacheDirectory: async () => 'cache/',
        exists: async (path: string) => present.has(path),
        createDirectory: async () => 'cache/books',
        moveFile: async (from: string, to: string) => {
          moved.push({ from, to })
          present.delete(from)
          present.add(to)
        },
      },
    } as never)

    await expect(composeRemoteCachePath({ simpleId: 'simple-1', extension: '.epub' })).resolves.toBe(
      'cache/books/simple-1.epub',
    )
    expect(moved).toEqual([
      { from: 'cache/simple-1.epub', to: 'cache/books/simple-1.epub' },
      { from: 'cache/simple-1.epub.part', to: 'cache/books/simple-1.epub.part' },
    ])
  })

  it('keeps imported books outside the download cache', () => {
    expect(isLibraryBookPath('file:///docs/keepcape/books/a.epub')).toBe(true)
    expect(isLibraryBookPath('file:///docs/keepcape/cache/books/a.epub')).toBe(false)
    expect(isCacheBookPath('file:///docs/keepcape/cache/books/a.epub')).toBe(true)
    expect(isCacheBookPath('keepcape/books/a.epub')).toBe(false)
  })
})
