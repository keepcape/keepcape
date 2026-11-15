import { afterEach, describe, expect, it } from 'vitest'
import { setHostContext } from '@/hostContext'
import {
  composeRemoteCachePath,
  joinRemoteCachePath,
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
    ).resolves.toBe('cache/simple-1.epub')
  })
})
