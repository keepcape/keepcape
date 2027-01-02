import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Resource } from '@/bookshelf/types'
import { setHostContext } from '@/hostContext'

const load = vi.fn()
const dispose = vi.fn(async () => undefined)
const getCover = vi.fn()
const getMetadata = vi.fn()
const updateResource = vi.fn(async (_ownerId: string, resource: Resource) => resource)
const putCover = vi.fn(async () => undefined)
const getCoverRow = vi.fn(async () => undefined)
const loaderContext = { id: 'sha-1' }

vi.mock('@/mediaTypes/registerFormatCapabilities', () => ({
  registerFormatCapabilities: async () => undefined,
}))

vi.mock('@/reader/createHeadlessFileLoader', () => ({
  createHeadlessFileLoader: async () => ({
    load: (...args: unknown[]) => {
      const options = args[1] as { id?: string } | undefined
      loaderContext.id = options?.id || 'sha-1'
      return load(...args)
    },
    dispose,
    getFileParser: () => ({ getCover, getMetadata }),
    context: loaderContext,
  }),
}))

const createResource = (): Resource => ({
  id: 1,
  simpleId: 'simple-1',
  handle: 'cache/book.epub',
  fileName: 'book.epub',
  extension: '.epub',
  coverStatus: 'pending',
  coverErrorCount: 0,
})

let storedResource: Resource | undefined

describe('extractResourceCover', () => {
  afterEach(() => {
    setHostContext(undefined as never)
    storedResource = undefined
    loaderContext.id = 'sha-1'
    vi.clearAllMocks()
  })

  const installHost = (resource: Resource = createResource()) => {
    storedResource = resource
    const host = {
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          get: async () => storedResource,
          update: async (ownerId: string, next: Resource) => {
            storedResource = next
            return updateResource(ownerId, next)
          },
        },
        cover: { get: getCoverRow, put: putCover },
      },
      globalWorker: {
        resizeImage: async (blob: Blob) => blob,
      },
      fileVisitor: {
        exists: async () => true,
        readFile: vi.fn(),
      },
    }
    setHostContext(host as never)
    return host as never
  }

  it('passes an OPFS path to the file url parser', async () => {
    const host = {
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          get: async () => ({ id: 1 }),
          update: updateResource,
        },
        cover: { get: getCoverRow, put: putCover },
      },
      globalWorker: {
        resizeImage: async (blob: Blob) => blob,
      },
      fileVisitor: {
        exists: async () => true,
        readFile: vi.fn(),
      },
    }
    setHostContext(host as never)
    getCover.mockResolvedValue(null)
    getMetadata.mockResolvedValue({ title: 'Book' })
    const { extractResourceCover } = await import('@/bookshelf/cover/extractResourceCover')
    await extractResourceCover({ ...createResource(), opfs: true }, undefined, host as never)
    expect(load).toHaveBeenCalledWith(
      'cache/book.epub',
      expect.objectContaining({
        id: 'simple-1',
        fileName: 'book.epub',
      }),
    )
  })

  it('marks done when getCover returns no image', async () => {
    const host = installHost()
    getCover.mockResolvedValue(null)
    getMetadata.mockResolvedValue({ title: 'Book', author: ['Jane'] })
    const { extractResourceCover } = await import('@/bookshelf/cover/extractResourceCover')
    const result = await extractResourceCover(createResource(), undefined, host)
    expect(load).toHaveBeenCalledWith(
      'cache/book.epub',
      expect.objectContaining({
        id: 'simple-1',
        fileName: 'book.epub',
        preferRemoteRange: true,
      }),
    )
    expect(result.resource.coverStatus).toBe('done')
    expect(result.resource.title).toBe('Book')
    expect(result.resource.author).toBe('Jane')
    expect(result.resource.resourceId).toBeUndefined()
    expect(putCover).not.toHaveBeenCalled()
    expect(updateResource).toHaveBeenCalled()
    expect(updateResource.mock.calls[0]?.[1]).not.toHaveProperty('resourceId')
  })

  it('fills bibliographic fields when cover is already done', async () => {
    getMetadata.mockResolvedValue({
      title: 'Book',
      author: ['Jane', 'John'],
      publisher: 'Press',
      issueDate: '2020-01-01',
    })
    const resource = {
      ...createResource(),
      resourceId: 'sha-db',
      coverStatus: 'done' as const,
    }
    const host = installHost(resource)
    const { extractResourceCover } = await import('@/bookshelf/cover/extractResourceCover')
    const result = await extractResourceCover(resource, undefined, host)
    expect(load).toHaveBeenCalledWith(
      'cache/book.epub',
      expect.objectContaining({
        id: 'simple-1',
        fileName: 'book.epub',
      }),
    )
    expect(getCover).not.toHaveBeenCalled()
    expect(result.resource.author).toBe('Jane、John')
    expect(result.resource.publisher).toBe('Press')
    expect(result.resource.issueDate).toBe('2020-01-01')
    expect(result.resource.coverStatus).toBe('done')
    expect(result.resource.resourceId).toBe('sha-db')
    expect(updateResource.mock.calls[0]?.[1]).toMatchObject({ resourceId: 'sha-db' })
  })

  it('does not persist simpleId as cover resourceId', async () => {
    const host = installHost()
    getCover.mockResolvedValue(new Blob(['cover'], { type: 'image/jpeg' }))
    getMetadata.mockResolvedValue({ title: 'Book' })
    const { extractResourceCover } = await import('@/bookshelf/cover/extractResourceCover')
    const result = await extractResourceCover(createResource(), undefined, host)
    expect(load).toHaveBeenCalledWith(
      'cache/book.epub',
      expect.objectContaining({
        id: 'simple-1',
        fileName: 'book.epub',
      }),
    )
    expect(result.resource.resourceId).toBeUndefined()
    expect(result.cover?.simpleId).toBe('simple-1')
    expect(result.cover).not.toHaveProperty('resourceId')
    expect(putCover).toHaveBeenCalledWith(
      'user-a',
      expect.objectContaining({
        simpleId: 'simple-1',
      }),
    )
    expect(putCover.mock.calls[0]?.[1]).not.toHaveProperty('resourceId')
  })

  it('reads a pdf cover from the local cache instead of remote ranges', async () => {
    getCover.mockResolvedValue(null)
    getMetadata.mockResolvedValue(null)
    const resource = {
      ...createResource(),
      handle: 'https://pan.baidu.com/rest/2.0/xpan/multimedia#1',
      fileName: 'book.PDF',
      extension: '.PDF',
    }
    const host = installHost(resource)
    const { extractResourceCover } = await import('@/bookshelf/cover/extractResourceCover')
    await extractResourceCover(resource, undefined, host)
    const options = load.mock.calls.at(-1)?.[1] as { preferRemoteRange?: boolean }
    expect(options.preferRemoteRange).not.toBe(true)
  })

  describe('synced book without a local file', () => {
    const synced = (): Resource => ({ ...createResource(), handle: null, size: 4, filePath: 'files/aa/book' })
    const installSyncedHost = (cachedLength: number) => {
      const host = installHost(synced()) as unknown as {
        storage: { resource: Record<string, unknown> }
        fileVisitor: Record<string, unknown>
      }
      host.storage.resource.getBySimpleId = async () => storedResource
      Object.assign(host.fileVisitor, {
        supportFileSystem: () => true,
        getCacheDirectory: async () => 'cache/',
        exists: async () => cachedLength > 0,
        getFileLength: async () => cachedLength,
        deleteFile: vi.fn(async () => undefined),
      })
      getCover.mockResolvedValue(null)
      getMetadata.mockResolvedValue({ title: 'Book', author: ['Jane'] })
      return host
    }

    it.each([0, 2])('waits for the book to be opened (cached bytes: %i)', async (cachedLength) => {
      const host = installSyncedHost(cachedLength)
      const { extractResourceCover } = await import('@/bookshelf/cover/extractResourceCover')
      const resource = synced()
      const result = await extractResourceCover(resource, undefined, host as never)
      expect(result.resource).toBe(resource)
      expect(load).not.toHaveBeenCalled()
      expect(updateResource).not.toHaveBeenCalled()
    })

    it('extracts from a complete cache and keeps it', async () => {
      const host = installSyncedHost(4)
      const { extractResourceCover } = await import('@/bookshelf/cover/extractResourceCover')
      const result = await extractResourceCover(synced(), undefined, host as never)
      expect(load).toHaveBeenCalledTimes(1)
      expect(result.resource).toMatchObject({ coverStatus: 'done', author: 'Jane' })
      expect(host.fileVisitor.deleteFile).not.toHaveBeenCalled()
    })

    it('extracts from the opened reader', async () => {
      const host = installSyncedHost(0)
      const { persistOpenedResourceCover } = await import('@/bookshelf/cover/extractResourceCover')
      const reader = { context: { id: 'simple-1' }, getFileParser: () => ({ getCover, getMetadata }) }
      await persistOpenedResourceCover(reader as never, host as never)
      expect(load).not.toHaveBeenCalled()
      expect(storedResource).toMatchObject({ coverStatus: 'done', author: 'Jane' })
    })
  })

  it('stops retrying after three extract errors', async () => {
    getCover.mockRejectedValue(new Error('parse failed'))
    const { extractResourceCover } = await import('@/bookshelf/cover/extractResourceCover')
    let resource = createResource()
    const host = installHost(resource)
    for (let index = 0; index < 3; index += 1) {
      resource = (await extractResourceCover(resource, undefined, host)).resource
    }
    expect(resource.coverErrorCount).toBe(3)
    expect(resource.coverStatus).toBe('failed')
  })
})
