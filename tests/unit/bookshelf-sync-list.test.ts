import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter, EventNames } from '@foxycape/core/kernal'
import { UserEventNames } from '../testUserSession'
import type { SegmentSummaryGeneratorContextDeps } from '@/ai/summary/useSegmentSummaryGenerator'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import type { Resource } from '@/bookshelf/types'
import { getHostContext, setHostContext } from '@/hostContext'
import type { IBookshelfPorts } from '@/bookshelf/IBookshelfPorts'
import { TableNames } from '@/storage/TableNames'
import { RESOURCE_SETTINGS_TABLE } from '@/storage/resourceSettings'
import { toSpineTextsFilePath } from '@/services/texts/SpineTextsFileStore'

const shelfPorts = () => getHostContext() as unknown as IBookshelfPorts

const summaryDeps = {} as SegmentSummaryGeneratorContextDeps

const extractResourceCover = vi.fn(async (resource: Resource) => ({
  resource: { ...resource, coverStatus: 'done' as const },
}))

vi.mock('@/bookshelf/cover/extractResourceCover', () => ({
  extractResourceCover: (...args: unknown[]) => extractResourceCover(...args),
}))

const createMemoryResourceStore = () => {
  const rows = new Map<number, Resource>()
  let nextId = 1
  return {
    add: async (_ownerId: string, resource: Resource) => {
      const saved = { ...resource, id: nextId }
      rows.set(nextId, saved)
      nextId += 1
      return saved
    },
    get: async (_ownerId: string, id: number) => rows.get(id),
    getBySimpleId: async (_ownerId: string, simpleId: string) =>
      [...rows.values()].find((item) => item.simpleId === simpleId),
    getByResourceId: async (_ownerId: string, resourceId: string) =>
      [...rows.values()].find((item) => item.resourceId === resourceId),
    list: async () => [...rows.values()],
    update: async (_ownerId: string, resource: Resource) => {
      if (resource.id != null) {
        rows.set(resource.id, { ...rows.get(resource.id), ...resource })
      }
    },
    delete: async (_ownerId: string, id: number) => {
      rows.delete(id)
    },
  }
}

describe('bookshelf sync list', () => {
  const deletedFiles: string[] = []
  const deletedCoverIds: string[] = []
  const deletedImageSizeIds: string[] = []
  const deletedKv: { tableName: string; key: string }[] = []
  const deletedSummaries: string[] = []
  let events: EventEmitter

  beforeEach(() => {
    setActivePinia(createPinia())
    deletedFiles.length = 0
    deletedCoverIds.length = 0
    deletedImageSizeIds.length = 0
    deletedKv.length = 0
    deletedSummaries.length = 0
    events = new EventEmitter()
    const resource = createMemoryResourceStore()
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      events,
      storage: {
        resource,
        folder: {
          list: async () => [],
        },
        cover: {
          get: async () => undefined,
          delete: async (_ownerId: string, simpleId: string) => {
            deletedCoverIds.push(simpleId)
          },
        },
        imageSize: {
          deleteBySimpleId: async (_ownerId: string, simpleId: string) => {
            deletedImageSizeIds.push(simpleId)
          },
        },
        segmentSummary: {
          deleteByResource: async (_ownerId: string, id: string) => {
            deletedSummaries.push(id)
          },
        },
        kv: {
          getAll: async () => new Map(),
          delete: async (tableName: string, key: string) => {
            deletedKv.push({ tableName, key })
          },
        },
      },
      fileVisitor: {
        getCacheDirectory: async () => 'cache/',
        deleteFile: async (path: string) => {
          deletedFiles.push(path)
        },
      },
      collectedImage: { delete: async () => undefined },
    } as never)
  })

  afterEach(() => {
    setHostContext(undefined as never)
    vi.clearAllMocks()
  })

  const seedBook = async (overrides: Partial<Resource> = {}) => {
    const store = getHostContext().storage.resource
    return store.add('user-a', {
      simpleId: 'simple-1',
      resourceId: 'sha-1',
      fileName: 'book.epub',
      extension: '.epub',
      coverStatus: 'done',
      ...overrides,
    })
  }

  it('inserts a synced book that is not already on the shelf', async () => {
    const existing = await seedBook()
    const bookshelf = useBookshelfStore()
    await bookshelf.loadResources(shelfPorts())
    expect(bookshelf.resources).toHaveLength(1)

    events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'set', {
      key: 'sha-2',
      content: {
        id: 99,
        simpleId: 'simple-2',
        resourceId: 'sha-2',
        fileName: 'other.epub',
        coverStatus: 'done',
      },
    })

    await vi.waitFor(() => {
      expect(bookshelf.resources.map((item) => item.simpleId)).toEqual([
        'simple-2',
        existing.simpleId,
      ])
    })
  })

  it('ignores a set for a book already on the shelf', async () => {
    const existing = await seedBook({ title: 'Local' })
    const bookshelf = useBookshelfStore()
    await bookshelf.loadResources(shelfPorts())

    events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'set', {
      key: 'sha-1',
      content: {
        ...existing,
        title: 'From server',
      },
    })

    await Promise.resolve()
    expect(bookshelf.resources).toHaveLength(1)
    expect(bookshelf.resources[0]?.title).toBe('Local')
    expect(bookshelf.resources[0]?.filePath).toBeUndefined()
  })

  it('shows newer reading progress saved for a book already on the shelf', async () => {
    const existing = await seedBook({ progress: 0.1, lastReadDate: 100, duration: 5 })
    const bookshelf = useBookshelfStore()
    await bookshelf.loadResources(shelfPorts())
    const emit = (content: Resource) =>
      events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'set', {
        key: 'simple-1',
        content,
      })

    emit({ ...existing, progress: 0.3, lastReadDate: 200, duration: 15 })
    emit({ ...existing, progress: 0.1, lastReadDate: 100, duration: 5 })

    await Promise.resolve()
    expect(bookshelf.resources[0]).toMatchObject({ progress: 0.3, lastReadDate: 200, duration: 15 })
  })

  it('patches sync ids onto a book already on the shelf', async () => {
    const existing = await seedBook({ title: 'Local' })
    const bookshelf = useBookshelfStore()
    await bookshelf.loadResources(shelfPorts())

    events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'set', {
      key: 'sha-1',
      content: {
        ...existing,
        title: 'From server',
        filePath: 'oss-1',
      },
    })

    await Promise.resolve()
    expect(bookshelf.resources).toHaveLength(1)
    expect(bookshelf.resources[0]?.title).toBe('Local')
    expect(bookshelf.resources[0]?.filePath).toBe('oss-1')

    events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'set', {
      key: 'sha-1',
      content: {
        ...existing,
        filePath: '',
        customFileId: 'drive-1',
      },
    })

    await Promise.resolve()
    expect(bookshelf.resources[0]?.title).toBe('Local')
    expect(bookshelf.resources[0]?.filePath).toBeUndefined()
    expect(bookshelf.resources[0]?.customFileId).toBe('drive-1')
  })

  it('keeps the sync badge when a later set omits the cloud ids', async () => {
    const existing = await seedBook({ title: 'Local' })
    const bookshelf = useBookshelfStore()
    await bookshelf.loadResources(shelfPorts())

    events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'set', {
      key: 'sha-1',
      content: {
        ...existing,
        filePath: 'oss-1',
        customFileId: 'drive-1',
      },
    })
    await Promise.resolve()

    const { filePath: _filePath, customFileId: _customFileId, ...withoutCloudIds } =
      existing
    events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'set', {
      key: 'sha-1',
      content: withoutCloudIds,
    })

    await Promise.resolve()
    expect(bookshelf.resources[0]?.filePath).toBe('oss-1')
    expect(bookshelf.resources[0]?.customFileId).toBe('drive-1')
  })

  it('shows the cover and metadata that a later sync brings', async () => {
    extractResourceCover.mockImplementationOnce(async (resource: Resource) => ({ resource }) as never)
    const existing = await seedBook({ title: 'book.epub', coverStatus: 'pending', filePath: 'files/aa/book' })
    const bookshelf = useBookshelfStore()
    await bookshelf.loadResources(shelfPorts())
    bookshelf.prepareCover(shelfPorts(), bookshelf.resources[0]!)
    await vi.waitFor(() => expect(extractResourceCover).toHaveBeenCalled())

    const cover = 'data:image/jpeg;base64,/9j/4A=='
    vi.spyOn(getHostContext().storage.cover, 'get').mockResolvedValue({ simpleId: 'simple-1', cover })
    events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'set', {
      key: 'simple-1',
      content: { ...existing, title: 'Real title', author: 'Jane', coverStatus: 'done' },
    }, 'server')

    await vi.waitFor(() => expect(bookshelf.coverSrc(bookshelf.resources[0]!)).toBe(cover))
    expect(bookshelf.resources[0]).toMatchObject({ title: 'Real title', author: 'Jane', coverStatus: 'done' })
  })

  it('removes a synced book and clears local-only caches without touching summaries', async () => {
    const existing = await seedBook({
      opfs: true,
      handle: 'opfs/book.epub',
    })
    const bookshelf = useBookshelfStore()
    await bookshelf.loadResources(shelfPorts())
    bookshelf.openResourceDetail(shelfPorts(), summaryDeps, existing)
    bookshelf.toggleSelected(existing)
    await Promise.resolve()

    events.emit(EventNames.TableDataChange, TableNames.ResourceTableName, 'delete', {
      key: 'sha-1',
      resource: existing,
    })

    await vi.waitFor(() => {
      expect(bookshelf.resources).toHaveLength(0)
    })
    expect(deletedFiles).toEqual(
      expect.arrayContaining([
        'opfs/book.epub',
        'cache/books/simple-1.epub',
        toSpineTextsFilePath('simple-1'),
      ]),
    )
    expect(deletedCoverIds).toEqual(['simple-1'])
    expect(deletedImageSizeIds).toEqual(['simple-1'])
    expect(deletedKv).toContainEqual({
      tableName: RESOURCE_SETTINGS_TABLE,
      key: 'simple-1',
    })
    expect(deletedSummaries).toEqual([])
    expect(bookshelf.selectedIds).toEqual([])
    expect(bookshelf.detailResource).toBeNull()
  })

  it('starts cloud sync after the initial shelf load', async () => {
    let releaseList: (() => void) | undefined
    let listStarted = false
    const startIfEnabled = vi.fn(async () => {})
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      events: new EventEmitter(),
      cloudSynchronizer: { startIfEnabled },
      storage: {
        resource: {
          list: async () => {
            listStarted = true
            await new Promise<void>((resolve) => {
              releaseList = resolve
            })
            return [{ simpleId: 'simple-user', fileName: 'user.epub', coverStatus: 'done' }]
          },
          add: async (_ownerId: string, resource: Resource) => resource,
          get: async () => undefined,
          getBySimpleId: async () => undefined,
          getByResourceId: async () => undefined,
          update: async () => undefined,
          delete: async () => undefined,
        },
        folder: { list: async () => [] },
        kv: {
          get: async () => undefined,
          set: async () => undefined,
          getAll: async () => new Map(),
          delete: async () => undefined,
        },
      },
    } as never)
    const bookshelf = useBookshelfStore()
    const opening = bookshelf.loadResources(shelfPorts()).then(() => bookshelf.finishInitialShelf(shelfPorts()))
    await vi.waitFor(() => {
      expect(listStarted).toBe(true)
    })
    expect(startIfEnabled).not.toHaveBeenCalled()
    releaseList?.()
    await opening
    expect(bookshelf.resources.map((item) => item.simpleId)).toEqual(['simple-user'])
    expect(startIfEnabled).toHaveBeenCalledTimes(1)
  })

  it('reloads the signed-in shelf before starting cloud sync', async () => {
    let ownerId = ''
    let listCount = 0
    let releaseNext: (() => void) | undefined
    const startIfEnabled = vi.fn(async () => {})
    const events = new EventEmitter()
    setHostContext({
      account: { getOwnerId: async () => ownerId },
      owner: { getOwnerId: async () => ownerId },
      events,
      cloudSynchronizer: { startIfEnabled },
      storage: {
        resource: {
          list: async () => {
            listCount += 1
            if (listCount > 1) {
              await new Promise<void>((resolve) => {
                releaseNext = resolve
              })
            }
            if (!ownerId) {
              return [{ simpleId: 'guest-book', fileName: 'guest.epub', coverStatus: 'done' }]
            }
            return [
              { simpleId: 'user-book', fileName: 'user.epub', coverStatus: 'done' },
              { simpleId: 'guest-book', fileName: 'guest.epub', coverStatus: 'done' },
            ]
          },
          add: async (_ownerId: string, resource: Resource) => resource,
          get: async () => undefined,
          getBySimpleId: async () => undefined,
          getByResourceId: async () => undefined,
          update: async () => undefined,
          delete: async () => undefined,
        },
        folder: { list: async () => [] },
        kv: {
          get: async () => undefined,
          set: async () => undefined,
          getAll: async () => new Map(),
          delete: async () => undefined,
        },
      },
    } as never)

    const bookshelf = useBookshelfStore()
    bookshelf.openResourceDetail(shelfPorts(), summaryDeps, { simpleId: 'guest-book', fileName: 'guest.epub' })
    bookshelf.toggleEditing()
    bookshelf.toggleSelected({ simpleId: 'guest-book', fileName: 'guest.epub' })
    await bookshelf.loadResources(shelfPorts())
    expect(bookshelf.resources.map((item) => item.simpleId)).toEqual(['guest-book'])
    expect(startIfEnabled).not.toHaveBeenCalled()

    ownerId = 'user-a'
    events.emit(UserEventNames.LoginSuccessfully)
    await vi.waitFor(() => {
      expect(listCount).toBe(2)
    })
    expect(bookshelf.resources).toEqual([])
    expect(bookshelf.folders).toEqual([])
    expect(bookshelf.selectedIds).toEqual([])
    expect(bookshelf.detailResource).toBeNull()
    expect(bookshelf.isInitialLoading).toBe(true)
    expect(startIfEnabled).not.toHaveBeenCalled()

    releaseNext?.()
    await vi.waitFor(() => {
      expect(startIfEnabled).toHaveBeenCalledTimes(1)
    })
    expect(bookshelf.resources.map((item) => item.simpleId)).toEqual(['user-book', 'guest-book'])
    expect(bookshelf.isInitialLoading).toBe(false)
  })

  it('starts cloud sync when the shelf load is skipped', async () => {
    const startIfEnabled = vi.fn(async () => {})
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      events: new EventEmitter(),
      cloudSynchronizer: { startIfEnabled },
      storage: {
        resource: {
          list: async () => [],
        },
      },
    } as never)
    const bookshelf = useBookshelfStore()
    await bookshelf.finishInitialShelf(shelfPorts())
    expect(startIfEnabled).toHaveBeenCalledTimes(1)
  })
})
