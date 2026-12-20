import { describe, expect, it, vi } from 'vitest'
import { resolveBookshelfSource, resolveWorkspaceSource } from '@/bookshelf/openBookshelfResource'

describe('resolveBookshelfSource', () => {
  it('keeps an OPFS path as a string for the file url parser', async () => {
    const readFile = vi.fn()
    const fileVisitor = { readFile, exists: async () => true }

    await expect(
      resolveBookshelfSource(
        {
          handle: 'books/demo.epub',
          fileName: 'demo.epub',
          opfs: true,
        },
        fileVisitor,
      ),
    ).resolves.toBe('books/demo.epub')
    expect(readFile).not.toHaveBeenCalled()
  })

  it('keeps the original handle when the book is not a native path', async () => {
    const readFile = vi.fn()
    const fileVisitor = { readFile, exists: async () => true }

    await expect(
      resolveBookshelfSource(
        {
          handle: '/static/sample.epub',
          fileName: 'sample.epub',
        },
        fileVisitor,
      ),
    ).resolves.toBe('/static/sample.epub')
    expect(readFile).not.toHaveBeenCalled()
  })

  it('passes a Windows drive path through after exists() succeeds', async () => {
    const exists = vi.fn(async () => true)
    const fileVisitor = { exists, readFile: vi.fn() }

    const handle = 'H:\\BaiduNetdiskWorkspace\\test\\epub\\四川深度游Follow Me.epub'
    await expect(
      resolveBookshelfSource(
        {
          handle,
          fileName: '四川深度游Follow Me.epub',
        },
        fileVisitor,
      ),
    ).resolves.toBe(handle)
    expect(exists).toHaveBeenCalledWith(handle)
  })

  it('passes an Android content URI through after exists() succeeds', async () => {
    const exists = vi.fn(async () => true)
    const handle = 'content://com.android.providers.downloads.documents/document/msf:12'
    const fileVisitor = { exists, readFile: vi.fn() }

    await expect(
      resolveBookshelfSource(
        {
          handle,
          fileName: 'demo.epub',
        },
        fileVisitor,
      ),
    ).resolves.toBe(handle)
    expect(exists).toHaveBeenCalledWith(handle)
  })

  it('returns undefined when a native URI is no longer readable', async () => {
    const exists = vi.fn(async () => false)
    const fileVisitor = { exists, readFile: vi.fn() }

    await expect(
      resolveBookshelfSource(
        {
          handle: 'content://com.android.fileexplorer.documents/document/primary:Download/book.azw3',
          fileName: 'book.azw3',
        },
        fileVisitor,
      ),
    ).resolves.toBeUndefined()
    expect(exists).toHaveBeenCalled()
  })

  it('still returns undefined for a missing local file even when a remote id exists', async () => {
    const fileVisitor = { exists: async () => false, readFile: vi.fn() }

    await expect(
      resolveBookshelfSource(
        {
          handle: 'content://com.android.fileexplorer.documents/document/primary:Download/book.azw3',
          fileName: 'book.azw3',
          remoteResourceId: 'oss-9',
        },
        fileVisitor,
      ),
    ).resolves.toBeUndefined()
  })
})

describe('resolveWorkspaceSource', () => {
  it('passes an Android content URI through after exists() succeeds', async () => {
    const exists = vi.fn(async () => true)
    const uri = 'content://com.android.fileexplorer.documents/document/primary:Download/book.azw3'
    const fileVisitor = { exists, readFile: vi.fn() }

    await expect(resolveWorkspaceSource(uri, fileVisitor)).resolves.toBe(uri)
    expect(exists).toHaveBeenCalledWith(uri)
  })

  it('does not pass a raw content URI through when the file cannot be read', async () => {
    const fileVisitor = { exists: async () => false, readFile: vi.fn() }

    await expect(
      resolveWorkspaceSource(
        'content://com.android.providers.downloads.documents/document/msf:12',
        fileVisitor,
      ),
    ).resolves.toBeUndefined()
  })

  it('passes a Windows drive path through after exists() succeeds', async () => {
    const exists = vi.fn(async () => true)
    const handle = 'H:\\BaiduNetdiskWorkspace\\test\\epub\\四川深度游Follow Me.epub'
    const fileVisitor = { exists, readFile: vi.fn() }

    await expect(resolveWorkspaceSource(handle, fileVisitor)).resolves.toBe(handle)
    expect(exists).toHaveBeenCalledWith(handle)
  })

  it('keeps http and relative sources unchanged', async () => {
    const fileVisitor = { readFile: vi.fn(), exists: async () => true }

    await expect(resolveWorkspaceSource('/static/sample.epub', fileVisitor)).resolves.toBe(
      '/static/sample.epub',
    )
  })
})
