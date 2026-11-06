import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveBookshelfSource, resolveWorkspaceSource } from '@/bookshelf/openBookshelfResource'
import { setHostContext } from '@/hostContext'

describe('resolveBookshelfSource', () => {
  afterEach(() => {
    setHostContext(undefined as never)
  })

  it('keeps an OPFS path as a string for the file url parser', async () => {
    const readFile = vi.fn()
    setHostContext({
      fileVisitor: { readFile, exists: async () => true },
    } as never)

    await expect(
      resolveBookshelfSource({
        handle: 'books/demo.epub',
        fileName: 'demo.epub',
        opfs: true,
      }),
    ).resolves.toBe('books/demo.epub')
    expect(readFile).not.toHaveBeenCalled()
  })

  it('keeps the original handle when the book is not a native path', async () => {
    const readFile = vi.fn()
    setHostContext({
      fileVisitor: { readFile },
    } as never)

    await expect(
      resolveBookshelfSource({
        handle: '/static/sample.epub',
        fileName: 'sample.epub',
      }),
    ).resolves.toBe('/static/sample.epub')
    expect(readFile).not.toHaveBeenCalled()
  })

  it('passes a Windows drive path through after exists() succeeds', async () => {
    const exists = vi.fn(async () => true)
    setHostContext({
      fileVisitor: { exists, readFile: vi.fn() },
    } as never)

    const handle = 'H:\\BaiduNetdiskWorkspace\\test\\epub\\四川深度游Follow Me.epub'
    await expect(
      resolveBookshelfSource({
        handle,
        fileName: '四川深度游Follow Me.epub',
      }),
    ).resolves.toBe(handle)
    expect(exists).toHaveBeenCalledWith(handle)
  })

  it('passes an Android content URI through after exists() succeeds', async () => {
    const exists = vi.fn(async () => true)
    const handle = 'content://com.android.providers.downloads.documents/document/msf:12'
    setHostContext({
      fileVisitor: { exists, readFile: vi.fn() },
    } as never)

    await expect(
      resolveBookshelfSource({
        handle,
        fileName: 'demo.epub',
      }),
    ).resolves.toBe(handle)
    expect(exists).toHaveBeenCalledWith(handle)
  })

  it('returns undefined when a native URI is no longer readable', async () => {
    const exists = vi.fn(async () => false)
    setHostContext({
      fileVisitor: { exists, readFile: vi.fn() },
    } as never)

    await expect(
      resolveBookshelfSource({
        handle: 'content://com.android.fileexplorer.documents/document/primary:Download/book.azw3',
        fileName: 'book.azw3',
      }),
    ).resolves.toBeUndefined()
    expect(exists).toHaveBeenCalled()
  })

  it('still returns undefined for a missing local file even when a remote id exists', async () => {
    setHostContext({
      fileVisitor: { exists: async () => false, readFile: vi.fn() },
    } as never)

    await expect(
      resolveBookshelfSource({
        handle: 'content://com.android.fileexplorer.documents/document/primary:Download/book.azw3',
        fileName: 'book.azw3',
        remoteResourceId: 'oss-9',
      }),
    ).resolves.toBeUndefined()
  })
})

describe('resolveWorkspaceSource', () => {
  afterEach(() => {
    setHostContext(undefined as never)
  })

  it('passes an Android content URI through after exists() succeeds', async () => {
    const exists = vi.fn(async () => true)
    const uri = 'content://com.android.fileexplorer.documents/document/primary:Download/book.azw3'
    setHostContext({
      fileVisitor: { exists, readFile: vi.fn() },
    } as never)

    await expect(resolveWorkspaceSource(uri)).resolves.toBe(uri)
    expect(exists).toHaveBeenCalledWith(uri)
  })

  it('does not pass a raw content URI through when the file cannot be read', async () => {
    setHostContext({
      fileVisitor: { exists: async () => false, readFile: vi.fn() },
    } as never)

    await expect(
      resolveWorkspaceSource('content://com.android.providers.downloads.documents/document/msf:12'),
    ).resolves.toBeUndefined()
  })

  it('passes a Windows drive path through after exists() succeeds', async () => {
    const exists = vi.fn(async () => true)
    const handle = 'H:\\BaiduNetdiskWorkspace\\test\\epub\\四川深度游Follow Me.epub'
    setHostContext({
      fileVisitor: { exists, readFile: vi.fn() },
    } as never)

    await expect(resolveWorkspaceSource(handle)).resolves.toBe(handle)
    expect(exists).toHaveBeenCalledWith(handle)
  })

  it('keeps http and relative sources unchanged', async () => {
    setHostContext({
      fileVisitor: { readFile: vi.fn() },
    } as never)

    await expect(resolveWorkspaceSource('/static/sample.epub')).resolves.toBe('/static/sample.epub')
  })
})
