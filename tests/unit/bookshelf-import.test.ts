import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseDirectoryName } from '@/fileVisitor/getDirectoryName'
import { CacheEventNames } from '@/cache'

import { useBookshelfStore } from '@/bookshelf/useBookshelfStore'
import type { BookshelfFolder, Resource } from '@/bookshelf/types'
import { upsertResourceInList } from '@/bookshelf/upsertResourceInList'
import { getHostContext, setHostContext } from '@/hostContext'
import type { IBookshelfPorts } from '@/bookshelf/IBookshelfPorts'

const shelfPorts = () => getHostContext() as unknown as IBookshelfPorts

const chooseBookFiles = vi.fn()
const chooseBookDirectories = vi.fn()
const cacheBytesChanged = vi.fn()
const getBookFileName = vi.fn(async (handle: string) => handle)
const importFile = vi.fn(async (handle: string, options?: { fileName?: string }) => ({
  simpleId: `simple-${handle}`,
  resourceId: `sha-${handle}`,
  size: handle.length,
  handle,
  opfs: false,
  fileName: options?.fileName || (await getBookFileName(handle)),
}))
const extractResourceCover = vi.fn(async (resource: Resource) => ({
  resource: { ...resource, coverStatus: 'done' as const, author: resource.author ?? '' },
}))

vi.mock('@/bookshelf/chooseBookFiles', () => ({
  chooseBookFiles: (...args: unknown[]) => chooseBookFiles(...args),
  chooseBookDirectories: (...args: unknown[]) => chooseBookDirectories(...args),
  getBookFileName: (...args: unknown[]) => getBookFileName(...args),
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

const createMemoryFolderStore = () => {
  const rows = new Map<string, BookshelfFolder>()
  let nextId = 1
  return {
    add: async (_ownerId: string, folder: Omit<BookshelfFolder, 'id' | 'ownerId'> & { id?: string }) => {
      const saved: BookshelfFolder = {
        ...folder,
        id: folder.id ?? `folder-${nextId}`,
        parentId: folder.parentId ?? null,
      }
      nextId += 1
      rows.set(saved.id, saved)
      return saved
    },
    get: async (_ownerId: string, id: string) => rows.get(id),
    list: async () => [...rows.values()],
    listByParent: async (_ownerId: string, parentId: string | null) =>
      [...rows.values()].filter((item) => (item.parentId ?? null) === parentId),
    update: async (_ownerId: string, folder: BookshelfFolder) => {
      rows.set(folder.id, folder)
    },
    delete: async (_ownerId: string, id: string) => {
      rows.delete(id)
    },
  }
}

type MockDir = {
  files: string[]
  dirs: string[]
}

const createTreeVisitor = (tree: Record<string, MockDir>) => ({
  deleteFile: async () => undefined,
  getDirectoryName: async (directory: string) => parseDirectoryName(directory),
  getFiles: async (directory: string) => tree[directory]?.files ?? [],
  getDirectories: async (directory: string) => tree[directory]?.dirs ?? [],
  checkContainFiles: async (directory: string) => {
    const walk = (path: string): boolean => {
      const node = tree[path]
      if (!node) {
        return false
      }
      return node.files.length > 0 || node.dirs.some((child) => walk(child))
    }
    return walk(directory)
  },
  getFileCount: async (directory: string) => {
    const walk = (path: string): number => {
      const node = tree[path]
      if (!node) {
        return 0
      }
      return node.files.length + node.dirs.reduce((sum, child) => sum + walk(child), 0)
    }
    return walk(directory)
  },
})

describe('upsertResourceInList', () => {
  it('appends a new book at the front and swaps one slot without rematerializing others', () => {
    const first = { id: 1, simpleId: 'a', fileName: 'a.epub' }
    const second = { id: 2, simpleId: 'b', fileName: 'b.epub' }
    const afterFirst = upsertResourceInList([], first)
    expect(afterFirst.map((item) => item.id)).toEqual([1])
    const afterSecond = upsertResourceInList(afterFirst, second)
    expect(afterSecond.map((item) => item.id)).toEqual([2, 1])
    const renamed = { ...first, fileName: 'renamed.epub' }
    const updated = upsertResourceInList(afterSecond, renamed)
    expect(updated).toHaveLength(2)
    expect(updated.find((item) => item.id === 1)?.fileName).toBe('renamed.epub')
    expect(updated.find((item) => item.id === 2)).toBe(second)
  })
})

describe('bookshelf import', () => {
  afterEach(() => {
    setHostContext(undefined as never)
    vi.clearAllMocks()
  })

  const booksTree = {
    Books: {
      files: ['Books/a.epub'],
      dirs: ['Books/SciFi'],
    },
    'Books/SciFi': {
      files: ['Books/SciFi/b.epub'],
      dirs: [],
    },
  }

  beforeEach(() => {
    setActivePinia(createPinia())
    const resource = createMemoryResourceStore()
    const folder = createMemoryFolderStore()
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      supportChooseDirectories: () => true,
      storage: {
        resource,
        folder,
        cover: {
          get: async () => undefined,
          put: async () => undefined,
          delete: async () => undefined,
        },
        kv: {
          get: async () => null,
          getAll: async () => new Map(),
          set: async () => undefined,
          delete: async () => undefined,
          list: async () => [],
          count: async () => 0,
        },
      },
      fileVisitor: createTreeVisitor(booksTree),
      fileImporter: { importFile },
      events: {
        emit: (name: string) => {
          if (name === CacheEventNames.BytesChanged) {
            cacheBytesChanged()
          }
        },
      },
      collectedImage: { delete: async () => undefined },
    } as never)
    getBookFileName.mockImplementation(async (handle: string) => handle)
    importFile.mockImplementation(async (handle: string, options?: { fileName?: string }) => ({
      simpleId: `simple-${handle}`,
      resourceId: `sha-${handle}`,
      size: handle.length,
      handle,
      opfs: false,
      fileName: options?.fileName || (await getBookFileName(handle)),
    }))
    chooseBookFiles.mockResolvedValue(['one.epub', 'two.epub'])
    chooseBookDirectories.mockResolvedValue(['Books'])
  })

  it('shows each imported book before the batch finishes', async () => {
    const bookshelf = useBookshelfStore()
    const seen: number[] = []
    const stop = bookshelf.$subscribe(() => {
      seen.push(bookshelf.resources.length)
    })
    await bookshelf.importFiles(shelfPorts())
    stop()
    expect(bookshelf.resources.map((item) => item.simpleId)).toEqual([
      'simple-two.epub',
      'simple-one.epub',
    ])
    expect(bookshelf.resources.map((item) => item.resourceId)).toEqual([
      'sha-two.epub',
      'sha-one.epub',
    ])
    expect(seen).toContain(1)
    expect(bookshelf.resources).toHaveLength(2)
    expect(bookshelf.importProgress).toBeNull()
    expect(bookshelf.isImporting).toBe(false)
    const stored = await getHostContext().storage.resource.getBySimpleId('user-a', 'simple-one.epub')
    expect(stored?.opfs).toBe(false)
    expect(stored?.handle).toBe('one.epub')
    expect(stored?.resourceId).toBe('sha-one.epub')
  })

  it('keeps an existing resourceId when a later import does not return one', async () => {
    const bookshelf = useBookshelfStore()
    chooseBookFiles.mockResolvedValue(['one.epub'])
    await bookshelf.importFiles(shelfPorts())
    importFile.mockImplementationOnce(async (handle: string, options?: { fileName?: string }) => ({
      simpleId: `simple-${handle}`,
      size: handle.length,
      handle,
      opfs: false,
      fileName: options?.fileName || (await getBookFileName(handle)),
    }))
    await bookshelf.importFiles(shelfPorts())
    const stored = await getHostContext().storage.resource.getBySimpleId('user-a', 'simple-one.epub')
    expect(stored?.resourceId).toBe('sha-one.epub')
  })

  it('keeps an Electron filesystem path and does not mark it as a private copy', async () => {
    const bookshelf = useBookshelfStore()
    const path = '/Users/me/Books/a.epub'
    chooseBookFiles.mockResolvedValue([path])
    getBookFileName.mockResolvedValue('a.epub')
    await bookshelf.importFiles(shelfPorts())
    const stored = await getHostContext().storage.resource.getBySimpleId('user-a', `simple-${path}`)
    expect(stored?.opfs).toBe(false)
    expect(stored?.handle).toBe(path)
    expect(stored?.simpleId).toBe(`simple-${path}`)
    expect(stored?.resourceId).toBe(`sha-${path}`)
  })

  it('deletes the previous private copy when a reimport stores a new path', async () => {
    const deleteFile = vi.fn(async () => undefined)
    getHostContext().fileVisitor.deleteFile = deleteFile
    importFile.mockImplementation(async (_handle: string, options?: { fileName?: string }) => ({
      simpleId: 'simple-same',
      size: 10,
      handle: 'opfs/old.epub',
      opfs: true,
      fileName: options?.fileName || 'same.epub',
    }))
    const bookshelf = useBookshelfStore()
    chooseBookFiles.mockResolvedValue(['same.epub'])
    await bookshelf.importFiles(shelfPorts())

    importFile.mockImplementation(async (_handle: string, options?: { fileName?: string }) => ({
      simpleId: 'simple-same',
      size: 10,
      handle: 'opfs/new.epub',
      opfs: true,
      fileName: options?.fileName || 'same.epub',
    }))
    await bookshelf.importFiles(shelfPorts())

    expect(deleteFile).toHaveBeenCalledWith('opfs/old.epub')
    const stored = await getHostContext().storage.resource.getBySimpleId('user-a', 'simple-same')
    expect(stored?.handle).toBe('opfs/new.epub')
    expect(stored?.fileName).toBe('same.epub')
  })

  it('stores a Web OPFS copy when the importer persists the file', async () => {
    importFile.mockImplementationOnce(async (handle: string, options?: { fileName?: string }) => ({
      simpleId: `simple-${handle}`,
      resourceId: `sha-${handle}`,
      size: handle.length,
      handle: `opfs/${handle}`,
      opfs: true,
      fileName: options?.fileName || handle,
    }))
    const bookshelf = useBookshelfStore()
    chooseBookFiles.mockResolvedValue(['picked.epub'])
    await bookshelf.importFiles(shelfPorts())
    const stored = await getHostContext().storage.resource.getBySimpleId('user-a', 'simple-picked.epub')
    expect(stored?.opfs).toBe(true)
    expect(stored?.handle).toBe('opfs/picked.epub')
  })

  it('creates nested folders from a directory tree and assigns folder ids', async () => {
    const bookshelf = useBookshelfStore()
    await bookshelf.importFolders(shelfPorts())
    const books = bookshelf.folders.find((folder) => folder.name === 'Books')
    const sciFi = bookshelf.folders.find((folder) => folder.name === 'SciFi')
    expect(books?.parentId).toBeNull()
    expect(sciFi?.parentId).toBe(books?.id)
    expect(bookshelf.resources.find((item) => item.fileName === 'Books/a.epub')?.folderId).toBe(
      books?.id,
    )
    expect(bookshelf.resources.find((item) => item.fileName === 'Books/SciFi/b.epub')?.folderId).toBe(
      sciFi?.id,
    )
  })

  it('nests the imported tree under the given parent folder', async () => {
    const bookshelf = useBookshelfStore()
    const parent = await bookshelf.createFolder(shelfPorts(), '文学')
    await bookshelf.importFolders(shelfPorts(), parent?.id)
    const books = bookshelf.folders.find((folder) => folder.name === 'Books')
    expect(books?.parentId).toBe(parent?.id)
  })

  it('keeps an empty folder visible while viewing recent imports', async () => {
    const bookshelf = useBookshelfStore()
    bookshelf.setShelfFilter('recent')
    const created = await bookshelf.createFolder(shelfPorts(), '新文件夹')
    expect(bookshelf.folderTree.some((node) => node.id === created?.id)).toBe(true)
  })

  it('moves an existing book into the newly created folder', async () => {
    const bookshelf = useBookshelfStore()
    chooseBookFiles.mockResolvedValue(['Books/a.epub'])
    await bookshelf.importFiles(shelfPorts())
    const existing = bookshelf.resources.find((item) => item.simpleId === 'simple-Books/a.epub')
    expect(existing?.folderId).toBeUndefined()
    await bookshelf.importFolders(shelfPorts())
    const books = bookshelf.folders.find((folder) => folder.name === 'Books')
    const moved = bookshelf.resources.find((item) => item.simpleId === 'simple-Books/a.epub')
    expect(moved?.folderId).toBe(books?.id)
  })

  it('does not mark Android content URIs as OPFS copies', async () => {
    const bookshelf = useBookshelfStore()
    const uri = 'content://com.android.providers.downloads.documents/document/msf:12'
    chooseBookFiles.mockResolvedValue([uri])
    getBookFileName.mockResolvedValue('demo.epub')
    await bookshelf.importFiles(shelfPorts())
    const stored = await getHostContext().storage.resource.getBySimpleId('user-a', `simple-${uri}`)
    expect(stored?.opfs).toBe(false)
    expect(stored?.handle).toBe(uri)
    expect(stored?.fileName).toBe('demo.epub')
  })

  it('shows the worker error text instead of [object Object]', async () => {
    importFile.mockRejectedValueOnce({
      eventId: '1',
      state: 'ERROR',
      error: 'Unsupported hash data type',
    })
    const bookshelf = useBookshelfStore()
    chooseBookFiles.mockResolvedValue(['broken.epub'])
    await bookshelf.importFiles(shelfPorts())
    expect(bookshelf.errorMessage).toBe('Unsupported hash data type')
    expect(bookshelf.resources).toHaveLength(0)
  })

  it('stops importing remaining files after cancelImport', async () => {
    const bookshelf = useBookshelfStore()
    getBookFileName.mockImplementation(async (handle: string) => {
      if (handle === 'one.epub') {
        bookshelf.cancelImport()
      }
      return handle
    })
    await bookshelf.importFiles(shelfPorts())
    expect(bookshelf.resources.map((item) => item.simpleId)).toEqual(['simple-one.epub'])
    expect(bookshelf.isImporting).toBe(false)
    expect(bookshelf.importProgress).toBeNull()
  })

  it('refreshes the sidebar cache after an OPFS import and after deleting that book', async () => {
    importFile.mockImplementationOnce(async (handle: string, options?: { fileName?: string }) => ({
      simpleId: `simple-${handle}`,
      resourceId: `sha-${handle}`,
      size: handle.length,
      handle: `opfs/${handle}`,
      opfs: true,
      fileName: options?.fileName || handle,
    }))
    const bookshelf = useBookshelfStore()
    chooseBookFiles.mockResolvedValue(['picked.epub'])
    await bookshelf.importFiles(shelfPorts())
    expect(cacheBytesChanged).toHaveBeenCalledTimes(1)

    getHostContext().fileVisitor.getCacheDirectory = async () => 'cache/'
    const saved = bookshelf.resources.find((item) => item.simpleId === 'simple-picked.epub')
    expect(saved?.id).toBeTypeOf('number')
    await bookshelf.deleteResource(shelfPorts(), saved!)
    expect(cacheBytesChanged).toHaveBeenCalledTimes(2)
  })

  it('deletes the composed official cache path without requiring handle', async () => {
    const deleted: string[] = []
    const resource = createMemoryResourceStore()
    const saved = await resource.add('user-a', {
      simpleId: 'simple-1',
      resourceId: 'sha-1',
      extension: '.epub',
      remoteResourceId: 'oss-9',
      fileName: 'book.epub',
    })
    setHostContext({
      ...getHostContext(),
      storage: {
        ...getHostContext().storage,
        resource,
        imageSize: { deleteBySimpleId: async () => undefined },
        segmentSummary: { deleteByResource: async () => undefined },
      },
      fileVisitor: {
        getCacheDirectory: async () => 'cache/',
        deleteFile: async (path: string) => {
          deleted.push(path)
        },
      },
    } as never)
    const bookshelf = useBookshelfStore()
    await bookshelf.loadResources(shelfPorts())
    await bookshelf.deleteResource(shelfPorts(), saved)
    expect(deleted).toContain('cache/books/simple-1.epub')
  })

  it('keeps the all filter when the first import fills an empty shelf', async () => {
    const bookshelf = useBookshelfStore()
    await bookshelf.importFiles(shelfPorts())
    expect(bookshelf.resources.length).toBeGreaterThan(0)
    expect(bookshelf.shelfFilter).toBe('all')
  })

  it('switches to recent when importing onto a shelf that already has books', async () => {
    const bookshelf = useBookshelfStore()
    await bookshelf.importFiles(shelfPorts())
    bookshelf.setShelfFilter('reading')
    chooseBookFiles.mockResolvedValue(['three.epub'])
    await bookshelf.importFiles(shelfPorts())
    expect(bookshelf.shelfFilter).toBe('recent')
  })

  it('keeps a filter the user picks while an import is running', async () => {
    const bookshelf = useBookshelfStore()
    await bookshelf.importFiles(shelfPorts())
    getBookFileName.mockImplementation(async (handle: string) => {
      if (handle === 'two.epub') {
        bookshelf.setShelfFilter('reading')
      }
      return handle
    })
    await bookshelf.importFiles(shelfPorts())
    expect(bookshelf.shelfFilter).toBe('reading')
  })

  it('switches to recent again on the next import after the user changed the filter', async () => {
    const bookshelf = useBookshelfStore()
    await bookshelf.importFiles(shelfPorts())
    getBookFileName.mockImplementation(async (handle: string) => {
      if (handle === 'two.epub') {
        bookshelf.setShelfFilter('reading')
      }
      return handle
    })
    await bookshelf.importFiles(shelfPorts())
    expect(bookshelf.shelfFilter).toBe('reading')
    getBookFileName.mockImplementation(async (handle: string) => handle)
    chooseBookFiles.mockResolvedValue(['three.epub'])
    await bookshelf.importFiles(shelfPorts())
    expect(bookshelf.shelfFilter).toBe('recent')
  })
})
