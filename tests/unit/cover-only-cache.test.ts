import { afterEach, describe, expect, it, vi } from 'vitest'
import { setHostContext } from '@/hostContext'
import {
  finishCoverOnlyCache,
  keepCoverCache,
  noteMissingCoverCache,
  resetCoverOnlyCache,
} from '@/bookshelf/cover/coverOnlyCache'

const resource = {
  simpleId: 'baidu:file-1',
  extension: '.pdf',
  size: 4,
}

const installVisitor = (input?: { length?: number; exists?: boolean }) => {
  const deleteFile = vi.fn(async () => undefined)
  const visitor = {
    supportFileSystem: () => true,
    getCacheDirectory: async () => 'cache/',
    exists: async () => input?.exists ?? false,
    getFileLength: async () => input?.length ?? 0,
    deleteFile,
  }
  setHostContext({
    fileVisitor: visitor,
  } as never)
  return { deleteFile, visitor }
}

describe('coverOnlyCache', () => {
  afterEach(() => {
    resetCoverOnlyCache()
    setHostContext(undefined as never)
  })

  it('deletes a cache created for a cover the reader never opened', async () => {
    const { deleteFile, visitor } = installVisitor()
    await noteMissingCoverCache(resource, visitor)
    await finishCoverOnlyCache(resource, visitor)
    expect(deleteFile).toHaveBeenCalledWith('cache/books/baidu_file-1.pdf')
  })

  it('treats a short file as missing and deletes it after the cover', async () => {
    const { deleteFile, visitor } = installVisitor({ exists: true, length: 1 })
    await noteMissingCoverCache(resource, visitor)
    await finishCoverOnlyCache(resource, visitor)
    expect(deleteFile).toHaveBeenCalledWith('cache/books/baidu_file-1.pdf')
  })

  it('keeps a cache that was already complete before the cover started', async () => {
    const { deleteFile, visitor } = installVisitor({ exists: true, length: resource.size })
    await noteMissingCoverCache(resource, visitor)
    await finishCoverOnlyCache(resource, visitor)
    expect(deleteFile).not.toHaveBeenCalled()
  })

  it('keeps the cache when the reader opens the book during cover extract', async () => {
    const { deleteFile, visitor } = installVisitor()
    await noteMissingCoverCache(resource, visitor)
    keepCoverCache(resource.simpleId)
    await finishCoverOnlyCache(resource, visitor)
    expect(deleteFile).not.toHaveBeenCalled()
  })

  it('does not mark a book the reader already started opening', async () => {
    const { deleteFile, visitor } = installVisitor()
    keepCoverCache(resource.simpleId)
    await noteMissingCoverCache(resource, visitor)
    await finishCoverOnlyCache(resource, visitor)
    expect(deleteFile).not.toHaveBeenCalled()
  })
})
