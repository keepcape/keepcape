import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  IMPORTED_FONT_DIR,
  canUseAppCache,
  clearAppCacheItems,
  getAppCacheSnapshot,
  getAppCacheTotalSize,
  invalidateAppCacheItems,
  listAppCacheItems,
  subscribeAppCacheChange,
} from '@/app-shell/appCache'
import { COLLECTED_IMAGES_DIR } from '@/image/collectedImage'
import { FULLTEXT_TRANSLATE_DIR } from '@/fulltext-translate/cache'
import {
  CURRENT_FONT_KEY,
  FONTS_TABLE,
  IMPORTED_FONTS_TABLE,
} from '@/mediaTypes/html/font/fontStorage'
import { SPINE_TEXTS_DIR } from '@/services/texts/spineTextFileCache'
import { setHostContext } from '@/hostContext'

const createHost = (overrides?: {
  sizes?: Record<string, number>
  cacheFolder?: string
  books?: Array<{
    handle?: string | { name: string }
    simpleId?: string
    resourceId?: string
    extension?: string
    size?: number
  }>
  currentFont?: { name: string; family: string; title: string; source: string }
}) => {
  const deletedDirs: string[] = []
  const deletedFiles: string[] = []
  const droppedTables: string[] = []
  const deletedKeys: Array<{ table: string; key: string }> = []
  const sizes = overrides?.sizes ?? {}
  const kv = new Map<string, Map<string, unknown>>()
  if (overrides?.currentFont) {
    kv.set(FONTS_TABLE, new Map([[CURRENT_FONT_KEY, overrides.currentFont]]))
  }

  const host = {
    fileVisitor: {
      supportFileSystem: () => true,
      getCacheDirectory: async () => overrides?.cacheFolder ?? '',
      getDirectorySize: async (path: string) => {
        if (sizes[path] == null) {
          throw new Error(`missing ${path}`)
        }
        return sizes[path]
      },
      getFileLength: async (path: string) => {
        const books = overrides?.books ?? []
        const byHandle = books.find((item) => item.handle === path)
        if (byHandle) {
          return byHandle.size ?? 0
        }
        const fileName = (path.split(/[/\\]/).pop() ?? path).toLowerCase()
        const byCache = books.find((item) => {
          const id = (item.simpleId || item.resourceId || '').toLowerCase()
          const ext = (item.extension || '').toLowerCase()
          return Boolean(id) && `${id}${ext}` === fileName
        })
        if (byCache) {
          return byCache.size ?? 0
        }
        throw new Error(`missing file ${path}`)
      },
      deleteDirectory: async (path: string) => {
        deletedDirs.push(path)
      },
      deleteFile: async (path: string) => {
        deletedFiles.push(path)
      },
    },
    account: {
      getOwnerId: async () => 'owner-1',
    },
    storage: {
      resource: {
        list: async () => overrides?.books ?? [],
      },
      kv: {
        dropTable: async (table: string) => {
          droppedTables.push(table)
          kv.delete(table)
        },
        delete: async (table: string, key: string) => {
          deletedKeys.push({ table, key })
          kv.get(table)?.delete(key)
        },
        get: async (table: string, key: string) => kv.get(table)?.get(key) ?? null,
      },
    },
    deletedDirs,
    deletedFiles,
    droppedTables,
    deletedKeys,
  }
  return host
}

describe('appCache', () => {
  afterEach(() => {
    invalidateAppCacheItems()
    setHostContext(undefined as never)
  })

  it('hides empty items and defaults only safe entries to selected', async () => {
    setHostContext(
      createHost({
        sizes: {
          [FULLTEXT_TRANSLATE_DIR]: 12,
          [SPINE_TEXTS_DIR]: 0,
          [IMPORTED_FONT_DIR]: 8,
          [COLLECTED_IMAGES_DIR]: 6,
        },
        cacheFolder: 'tmp-cache',
        books: [{ handle: 'book.epub', size: 40 }],
      }) as never,
    )

    const items = await listAppCacheItems()
    expect(items.map((item) => item.id)).toEqual(['fulltext', 'fonts', 'books', 'collectedImages'])
    expect(items.find((item) => item.id === 'fulltext')?.isSafe).toBe(true)
    expect(items.find((item) => item.id === 'fonts')?.isSafe).toBe(false)
    expect(items.find((item) => item.id === 'books')?.isSafe).toBe(false)
    expect(items.find((item) => item.id === 'collectedImages')?.isSafe).toBe(false)
    expect(await getAppCacheTotalSize()).toBe(66)
    expect(getAppCacheSnapshot()).toEqual(items)
  })

  it('reuses the last scan until refresh or invalidate', async () => {
    let sizeCalls = 0
    const host = createHost({
      sizes: {
        [FULLTEXT_TRANSLATE_DIR]: 12,
        [SPINE_TEXTS_DIR]: 0,
        [IMPORTED_FONT_DIR]: 0,
      },
    })
    const getDirectorySize = host.fileVisitor.getDirectorySize
    host.fileVisitor.getDirectorySize = async (path: string) => {
      sizeCalls += 1
      return getDirectorySize(path)
    }
    setHostContext(host as never)

    const first = await listAppCacheItems(true)
    const second = await listAppCacheItems()
    expect(second).toBe(first)
    const callsAfterReuse = sizeCalls
    await listAppCacheItems(true)
    expect(sizeCalls).toBeGreaterThan(callsAfterReuse)
  })

  it('does not delete the OPFS root and only clears selected items', async () => {
    const host = createHost({
      sizes: {
        [FULLTEXT_TRANSLATE_DIR]: 4,
        [SPINE_TEXTS_DIR]: 2,
        [IMPORTED_FONT_DIR]: 8,
      },
      cacheFolder: '',
      books: [{ handle: 'novel.epub', size: 16 }, { handle: { name: 'picker.epub' } }],
      currentFont: { name: 'imported:a', family: 'A', title: 'A', source: 'imported' },
    })
    setHostContext(host as never)

    expect(canUseAppCache()).toBe(true)
    await clearAppCacheItems(['fulltext', 'fonts'])
    expect(host.deletedDirs).toEqual([FULLTEXT_TRANSLATE_DIR, IMPORTED_FONT_DIR])
    expect(host.deletedDirs.includes('')).toBe(false)
    expect(host.deletedFiles).toEqual([])
    expect(host.droppedTables).toEqual([IMPORTED_FONTS_TABLE])
    expect(host.deletedKeys).toEqual([{ table: FONTS_TABLE, key: CURRENT_FONT_KEY }])
  })

  it('counts official cloud books from the composed cache path', async () => {
    setHostContext(
      createHost({
        sizes: {
          [FULLTEXT_TRANSLATE_DIR]: 0,
          [SPINE_TEXTS_DIR]: 0,
          [IMPORTED_FONT_DIR]: 0,
        },
        books: [{ simpleId: 'simple-1', extension: '.epub', size: 80 }],
      }) as never,
    )

    const items = await listAppCacheItems(true)
    expect(items.map((item) => item.id)).toEqual(['books'])
    expect(items.find((item) => item.id === 'books')?.size).toBe(80)
    expect(await getAppCacheTotalSize()).toBe(80)
  })

  it('does not double-count a book whose handle is the composed cache path', async () => {
    setHostContext(
      createHost({
        sizes: {
          [FULLTEXT_TRANSLATE_DIR]: 0,
          [SPINE_TEXTS_DIR]: 0,
          [IMPORTED_FONT_DIR]: 0,
        },
        books: [{ handle: 'simple-1.epub', simpleId: 'simple-1', extension: '.epub', size: 80 }],
      }) as never,
    )

    const items = await listAppCacheItems(true)
    expect(items.find((item) => item.id === 'books')?.size).toBe(80)
  })

  it('deletes only OPFS book files when books are selected', async () => {
    const host = createHost({
      books: [{ handle: 'kept-in-opfs.epub', size: 9 }, { handle: { name: 'local-picker.epub' } }],
    })
    setHostContext(host as never)

    await clearAppCacheItems(['books'])
    expect(host.deletedFiles).toEqual(['kept-in-opfs.epub', 'kept-in-opfs.epub.part'])
    expect(host.deletedDirs).toEqual([])
  })

  it('clears official cache files that have no handle', async () => {
    const host = createHost({
      books: [{ simpleId: 'simple-1', extension: '.epub', size: 80 }],
    })
    setHostContext(host as never)

    await clearAppCacheItems(['books'])
    expect(host.deletedFiles).toEqual(['simple-1.epub', 'simple-1.epub.part'])
  })

  it('deletes collected images only when selected', async () => {
    const host = createHost({
      sizes: {
        [FULLTEXT_TRANSLATE_DIR]: 4,
        [SPINE_TEXTS_DIR]: 0,
        [IMPORTED_FONT_DIR]: 0,
        [COLLECTED_IMAGES_DIR]: 12,
      },
    })
    setHostContext(host as never)

    await clearAppCacheItems(['fulltext'])
    expect(host.deletedDirs).toEqual([FULLTEXT_TRANSLATE_DIR])

    await clearAppCacheItems(['collectedImages'])
    expect(host.deletedDirs).toEqual([FULLTEXT_TRANSLATE_DIR, COLLECTED_IMAGES_DIR])
  })

  it('keeps remaining items in the snapshot and notifies listeners after a clear', async () => {
    setHostContext(
      createHost({
        sizes: {
          [FULLTEXT_TRANSLATE_DIR]: 12,
          [SPINE_TEXTS_DIR]: 0,
          [IMPORTED_FONT_DIR]: 8,
          [COLLECTED_IMAGES_DIR]: 6,
        },
        books: [{ handle: 'book.epub', size: 40 }],
      }) as never,
    )

    await listAppCacheItems(true)
    const notified = vi.fn()
    const stop = subscribeAppCacheChange(notified)
    await clearAppCacheItems(['fulltext'])
    expect(notified).toHaveBeenCalledTimes(2)
    expect(getAppCacheSnapshot()?.map((item) => item.id)).toEqual(['fonts', 'books', 'collectedImages'])
    stop()
  })

  it('discards a rescan that is still reading sizes while files are deleted', async () => {
    const host = createHost({
      sizes: {
        [FULLTEXT_TRANSLATE_DIR]: 12,
        [SPINE_TEXTS_DIR]: 0,
        [IMPORTED_FONT_DIR]: 8,
        [COLLECTED_IMAGES_DIR]: 6,
      },
      books: [{ handle: 'book.epub', size: 40 }],
    })
    setHostContext(host as never)
    await listAppCacheItems(true)

    let releaseScan: (() => void) | undefined
    const scanHold = new Promise<void>((resolve) => {
      releaseScan = resolve
    })
    const getDirectorySize = host.fileVisitor.getDirectorySize
    host.fileVisitor.getDirectorySize = async (path: string) => {
      await scanHold
      return getDirectorySize(path)
    }

    const notified = vi.fn()
    notified.mockImplementationOnce(() => {
      void listAppCacheItems(true)
    })
    const stop = subscribeAppCacheChange(notified)
    await clearAppCacheItems(['fulltext'])
    expect(notified).toHaveBeenCalledTimes(2)
    expect(getAppCacheSnapshot()?.map((item) => item.id)).toEqual(['fonts', 'books', 'collectedImages'])

    releaseScan?.()
    await Promise.resolve()
    await Promise.resolve()
    expect(getAppCacheSnapshot()?.map((item) => item.id)).toEqual(['fonts', 'books', 'collectedImages'])
    stop()
  })
})
