import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  canUseAppCache,
  clearAppCacheItems,
  getAppCacheSnapshot,
  getAppCacheTotalSize,
  invalidateAppCacheItems,
  listAppCacheItems,
  subscribeAppCacheChange,
} from '@/app-shell/appCache'
import { IMPORTED_FONT_DIR } from '@/services/font/importedFontDir'
import { COLLECTED_IMAGES_DIR } from '@/image/collectedImage'
import { FULLTEXT_TRANSLATE_DIR } from '@/fulltext-translate/cache'
import {
  CURRENT_FONT_KEY,
  FONTS_TABLE,
  IMPORTED_FONTS_TABLE,
} from '@/services/font/fontStorage'
import { SPINE_TEXTS_DIR } from '@/services/texts/ISpineTextsFileStore'
import { createBoundAppCache } from '@/app-shell/appCache'
import type { IAppCache } from '@/cache'
import * as remoteDownloadSession from '@/cache/remoteDownloadSession'
import { BOOKS_CACHE_DIR } from '@/cache/remoteCachePath'
import { FONT_PREVIEW_DIR } from '@/services/font/FontPreview'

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
  directories?: Record<string, string[]>
  extraFiles?: Record<string, number>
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
      getDirectories: async (path: string) => overrides?.directories?.[path] ?? [],
      getFileLength: async (path: string) => {
        if (overrides?.extraFiles && path in overrides.extraFiles) {
          return overrides.extraFiles[path]
        }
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
  let cache: IAppCache | undefined
  const bind = (host: { fileVisitor: unknown; storage: unknown; events?: unknown }) => {
    cache?.dispose()
    cache = createBoundAppCache(host as never)
    return cache
  }

  afterEach(() => {
    invalidateAppCacheItems(cache)
    cache?.dispose()
    cache = undefined
  })

  it('hides empty items and defaults only safe entries to selected', async () => {
    bind(
      createHost({
        sizes: {
          [FULLTEXT_TRANSLATE_DIR]: 12,
          [SPINE_TEXTS_DIR]: 0,
          [IMPORTED_FONT_DIR]: 8,
          [COLLECTED_IMAGES_DIR]: 6,
          [BOOKS_CACHE_DIR]: 40,
        },
        cacheFolder: '',
      }) as never,
    )

    const items = await listAppCacheItems(cache)
    expect(items.map((item) => item.id)).toEqual(['fulltext', 'fonts', 'books', 'collectedImages'])
    expect(items.find((item) => item.id === 'fulltext')?.isSafe).toBe(true)
    expect(items.find((item) => item.id === 'fonts')?.isSafe).toBe(false)
    expect(items.find((item) => item.id === 'books')?.isSafe).toBe(true)
    expect(items.find((item) => item.id === 'collectedImages')?.isSafe).toBe(false)
    expect(await getAppCacheTotalSize(cache)).toBe(66)
    expect(getAppCacheSnapshot(cache)).toEqual(items)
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
    bind(host as never)

    const first = await listAppCacheItems(cache, true)
    const second = await listAppCacheItems(cache)
    expect(second).toBe(first)
    const callsAfterReuse = sizeCalls
    await listAppCacheItems(cache, true)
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
    bind(host as never)

    expect(canUseAppCache(host.fileVisitor as never)).toBe(true)
    await clearAppCacheItems(cache, host.fileVisitor as never, ['fulltext', 'fonts'])
    expect(host.deletedDirs).toEqual([FULLTEXT_TRANSLATE_DIR, IMPORTED_FONT_DIR, FONT_PREVIEW_DIR])
    expect(host.deletedDirs.includes('')).toBe(false)
    expect(host.deletedFiles).toEqual([])
    expect(host.droppedTables).toEqual([IMPORTED_FONTS_TABLE])
    expect(host.deletedKeys).toEqual([{ table: FONTS_TABLE, key: CURRENT_FONT_KEY }])
  })

  it('adds preview images to the font cache size', async () => {
    bind(
      createHost({
        sizes: {
          [IMPORTED_FONT_DIR]: 8,
          [FONT_PREVIEW_DIR]: 3,
        },
        cacheFolder: '',
      }) as never,
    )

    const items = await listAppCacheItems(cache, true)
    expect(items.find((item) => item.id === 'fonts')?.size).toBe(11)
  })

  it('measures each feature directory under the cache root', async () => {
    bind(
      createHost({
        sizes: {
          [`cache/${FULLTEXT_TRANSLATE_DIR}`]: 12,
          [`cache/${BOOKS_CACHE_DIR}`]: 80,
        },
        cacheFolder: 'cache',
      }) as never,
    )

    const items = await listAppCacheItems(cache, true)
    expect(items.map((item) => item.id)).toEqual(['fulltext', 'books'])
    expect(items.find((item) => item.id === 'books')?.size).toBe(80)
    expect(await getAppCacheTotalSize(cache)).toBe(92)
  })

  it('deletes only the books directory when books are selected', async () => {
    const abort = vi.spyOn(remoteDownloadSession, 'abortRemoteDownloads').mockImplementation(() => undefined)
    const host = createHost({
      books: [{ handle: 'D:/books/local.epub', size: 9 }],
      cacheFolder: 'cache/',
    })
    bind(host as never)

    await clearAppCacheItems(cache, host.fileVisitor as never, ['books'])
    expect(abort).toHaveBeenCalledTimes(1)
    expect(host.deletedFiles).toEqual([])
    expect(host.deletedDirs).toEqual([`cache/${BOOKS_CACHE_DIR}`])
    abort.mockRestore()
  })

  it('does not abort downloads when another directory is cleared', async () => {
    const abort = vi.spyOn(remoteDownloadSession, 'abortRemoteDownloads').mockImplementation(() => undefined)
    const host = createHost({ cacheFolder: '' })
    bind(host as never)

    await clearAppCacheItems(cache, host.fileVisitor as never, ['fulltext'])
    expect(abort).not.toHaveBeenCalled()
    expect(host.deletedDirs).toEqual([FULLTEXT_TRANSLATE_DIR])
    abort.mockRestore()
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
    bind(host as never)

    await clearAppCacheItems(cache, host.fileVisitor as never, ['fulltext'])
    expect(host.deletedDirs).toEqual([FULLTEXT_TRANSLATE_DIR])

    await clearAppCacheItems(cache, host.fileVisitor as never, ['collectedImages'])
    expect(host.deletedDirs).toEqual([FULLTEXT_TRANSLATE_DIR, COLLECTED_IMAGES_DIR])
  })

  it('keeps remaining items in the snapshot and notifies listeners after a clear', async () => {
    const host = createHost({
      sizes: {
        [FULLTEXT_TRANSLATE_DIR]: 12,
        [SPINE_TEXTS_DIR]: 0,
        [IMPORTED_FONT_DIR]: 8,
        [COLLECTED_IMAGES_DIR]: 6,
        [BOOKS_CACHE_DIR]: 40,
      },
    })
    bind(host as never)

    await listAppCacheItems(cache, true)
    const notified = vi.fn()
    const stop = subscribeAppCacheChange(cache, notified)
    await clearAppCacheItems(cache, host.fileVisitor as never, ['fulltext'])
    expect(notified).toHaveBeenCalledTimes(2)
    expect(getAppCacheSnapshot(cache)?.map((item) => item.id)).toEqual(['fonts', 'books', 'collectedImages'])
    stop()
  })

  it('discards a rescan that is still reading sizes while files are deleted', async () => {
    const host = createHost({
      sizes: {
        [FULLTEXT_TRANSLATE_DIR]: 12,
        [SPINE_TEXTS_DIR]: 0,
        [IMPORTED_FONT_DIR]: 8,
        [COLLECTED_IMAGES_DIR]: 6,
        [BOOKS_CACHE_DIR]: 40,
      },
    })
    bind(host as never)
    await listAppCacheItems(cache, true)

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
      void listAppCacheItems(cache, true)
    })
    const stop = subscribeAppCacheChange(cache, notified)
    await clearAppCacheItems(cache, host.fileVisitor as never, ['fulltext'])
    expect(notified).toHaveBeenCalledTimes(2)
    expect(getAppCacheSnapshot(cache)?.map((item) => item.id)).toEqual(['fonts', 'books', 'collectedImages'])

    releaseScan?.()
    await Promise.resolve()
    await Promise.resolve()
    expect(getAppCacheSnapshot(cache)?.map((item) => item.id)).toEqual(['fonts', 'books', 'collectedImages'])
    stop()
  })

  it('drops the size snapshot when cache bytes change', async () => {
    const listeners = new Set<() => void>()
    const events = {
      on: (_name: string, listener: () => void) => {
        listeners.add(listener)
        return events
      },
      off: (_name: string, listener: () => void) => {
        listeners.delete(listener)
        return events
      },
      emit: () => {
        for (const listener of [...listeners]) {
          listener()
        }
        return true
      },
    }
    const host = createHost({
      sizes: {
        [FULLTEXT_TRANSLATE_DIR]: 12,
      },
    })
    bind({ ...host, events } as never)

    await listAppCacheItems(cache, true)
    expect(getAppCacheSnapshot(cache)?.map((item) => item.id)).toEqual(['fulltext'])
    const notified = vi.fn()
    const stop = subscribeAppCacheChange(cache, notified)
    events.emit()
    expect(getAppCacheSnapshot(cache)).toBeNull()
    expect(notified).toHaveBeenCalledTimes(1)
    stop()
  })
})

