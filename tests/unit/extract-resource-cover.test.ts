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

describe('extractResourceCover', () => {
  afterEach(() => {
    setHostContext(undefined as never)
    loaderContext.id = 'sha-1'
    vi.clearAllMocks()
  })

  const installHost = () => {
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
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
    } as never)
  }

  it('passes an OPFS path to the file url parser', async () => {
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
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
    } as never)
    getCover.mockResolvedValue(null)
    getMetadata.mockResolvedValue({ title: 'Book' })
    const { extractResourceCover } = await import('@/bookshelf/cover/extractResourceCover')
    await extractResourceCover({ ...createResource(), opfs: true })
    expect(load).toHaveBeenCalledWith(
      'cache/book.epub',
      expect.objectContaining({
        id: 'simple-1',
        fileName: 'book.epub',
      }),
    )
  })

  it('marks done when getCover returns no image', async () => {
    installHost()
    getCover.mockResolvedValue(null)
    getMetadata.mockResolvedValue({ title: 'Book', author: ['Jane'] })
    const { extractResourceCover } = await import('@/bookshelf/cover/extractResourceCover')
    const result = await extractResourceCover(createResource())
    expect(load).toHaveBeenCalledWith(
      'cache/book.epub',
      expect.objectContaining({
        id: 'simple-1',
        fileName: 'book.epub',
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
    installHost()
    getMetadata.mockResolvedValue({
      title: 'Book',
      author: ['Jane', 'John'],
      publisher: 'Press',
      issueDate: '2020-01-01',
    })
    const { extractResourceCover } = await import('@/bookshelf/cover/extractResourceCover')
    const result = await extractResourceCover({
      ...createResource(),
      resourceId: 'sha-db',
      coverStatus: 'done',
    })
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
    installHost()
    getCover.mockResolvedValue(new Blob(['cover'], { type: 'image/jpeg' }))
    getMetadata.mockResolvedValue({ title: 'Book' })
    const { extractResourceCover } = await import('@/bookshelf/cover/extractResourceCover')
    const result = await extractResourceCover(createResource())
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

  it('stops retrying after three extract errors', async () => {
    installHost()
    getCover.mockRejectedValue(new Error('parse failed'))
    const { extractResourceCover } = await import('@/bookshelf/cover/extractResourceCover')
    let resource = createResource()
    for (let index = 0; index < 3; index += 1) {
      resource = (await extractResourceCover(resource)).resource
    }
    expect(resource.coverErrorCount).toBe(3)
    expect(resource.coverStatus).toBe('failed')
  })
})
