import { getHostContext, hasHostContext } from '@/hostContext'
import { BOOKS_CACHE_DIR, resolveCachePath, TTS_CACHE_DIR } from '@/reader/remoteCachePath'
import { FULLTEXT_TRANSLATE_DIR } from '@/fulltext-translate/paths'
import {
  CURRENT_FONT_KEY,
  FONTS_TABLE,
  IMPORTED_FONTS_TABLE,
  loadCurrentFontRecord,
} from '@/mediaTypes/html/font/fontStorage'
import { SPINE_TEXTS_DIR } from '@/services/texts/spineTextFileCache'
import type { IFileVisitor } from '@/fileVisitor'
import { COLLECTED_IMAGES_DIR } from '@/image/collectedImage'
import { abortRemoteDownloads } from '@/reader/remoteDownloadSession'
import { FONT_PREVIEW_DIR } from '@/services/font/fontPreview'

export const IMPORTED_FONT_DIR = 'fonts/imported'

export type AppCacheItemId = 'fulltext' | 'spineTexts' | 'fonts' | 'books' | 'collectedImages' | 'tts'

export type AppCacheItem = {
  id: AppCacheItemId
  size: number
  isSafe: boolean
}

type CacheFeature = {
  id: AppCacheItemId
  relative: string
  isSafe: boolean
}

const cacheFeatures: CacheFeature[] = [
  { id: 'fulltext', relative: FULLTEXT_TRANSLATE_DIR, isSafe: true },
  { id: 'spineTexts', relative: SPINE_TEXTS_DIR, isSafe: true },
  { id: 'tts', relative: TTS_CACHE_DIR, isSafe: true },
  { id: 'fonts', relative: IMPORTED_FONT_DIR, isSafe: false },
  { id: 'books', relative: BOOKS_CACHE_DIR, isSafe: true },
  { id: 'collectedImages', relative: COLLECTED_IMAGES_DIR, isSafe: false },
]

const safeDirectorySize = async (fileVisitor: IFileVisitor, path: string): Promise<number> => {
  if (!path) {
    return 0
  }
  try {
    return await fileVisitor.getDirectorySize(path)
  } catch {
    return 0
  }
}

const safeDeleteDirectory = async (fileVisitor: IFileVisitor, path: string): Promise<void> => {
  if (!path) {
    return
  }
  try {
    await fileVisitor.deleteDirectory(path)
  } catch {
    // Missing or already-empty directories are fine.
  }
}

export const canUseAppCache = () => hasHostContext() && getHostContext().fileVisitor.supportFileSystem()

let cachedItems: AppCacheItem[] | null = null
let inflight: Promise<AppCacheItem[]> | null = null
let scanToken = 0
const listeners = new Set<() => void>()

export const getAppCacheSnapshot = () => cachedItems

export const subscribeAppCacheChange = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const notifyAppCacheChange = () => {
  for (const listener of listeners) {
    listener()
  }
}

const abandonInflightScan = () => {
  scanToken += 1
  inflight = null
}

export const invalidateAppCacheItems = () => {
  cachedItems = null
  abandonInflightScan()
  notifyAppCacheChange()
}

const commitCacheItems = (token: number, items: AppCacheItem[]) => {
  if (token !== scanToken) {
    return items
  }
  cachedItems = items
  return cachedItems
}

const loadAppCacheItems = async (token: number): Promise<AppCacheItem[]> => {
  if (!canUseAppCache()) {
    return commitCacheItems(token, [])
  }
  const { fileVisitor } = getHostContext()
  const items: AppCacheItem[] = []
  for (const feature of cacheFeatures) {
    let size = await safeDirectorySize(fileVisitor, await resolveCachePath(feature.relative))
    if (feature.id === 'fonts') {
      size += await safeDirectorySize(fileVisitor, await resolveCachePath(FONT_PREVIEW_DIR))
    }
    items.push({
      id: feature.id,
      size,
      isSafe: feature.isSafe,
    })
  }
  return commitCacheItems(
    token,
    items.filter((item) => item.size > 0),
  )
}

export const listAppCacheItems = async (refresh = false): Promise<AppCacheItem[]> => {
  if (inflight && !refresh) {
    return inflight
  }
  if (!refresh && cachedItems) {
    return cachedItems
  }
  const token = ++scanToken
  const request = loadAppCacheItems(token).finally(() => {
    if (inflight === request) {
      inflight = null
    }
  })
  inflight = request
  return request
}

export const getAppCacheTotalSize = async (refresh = false): Promise<number> => {
  const items = await listAppCacheItems(refresh)
  return items.reduce((sum, item) => sum + item.size, 0)
}

const clearImportedFonts = async (fileVisitor: IFileVisitor): Promise<void> => {
  await safeDeleteDirectory(fileVisitor, await resolveCachePath(IMPORTED_FONT_DIR))
  await safeDeleteDirectory(fileVisitor, await resolveCachePath(FONT_PREVIEW_DIR))
  const { storage } = getHostContext()
  await storage.kv.dropTable(IMPORTED_FONTS_TABLE)
  const current = await loadCurrentFontRecord(storage.kv)
  if (current?.source === 'imported') {
    await storage.kv.delete(FONTS_TABLE, CURRENT_FONT_KEY)
  }
}

const clearFeatureDirectory = async (fileVisitor: IFileVisitor, relative: string) => {
  await safeDeleteDirectory(fileVisitor, await resolveCachePath(relative))
}

export const clearAppCacheItems = async (ids: AppCacheItemId[]): Promise<void> => {
  if (!canUseAppCache() || ids.length === 0) {
    return
  }
  const selected = new Set(ids)
  cachedItems = (cachedItems ?? []).filter((item) => !selected.has(item.id))
  abandonInflightScan()
  notifyAppCacheChange()
  const { fileVisitor } = getHostContext()
  if (selected.has('books')) {
    abortRemoteDownloads()
    await clearFeatureDirectory(fileVisitor, BOOKS_CACHE_DIR)
  }
  if (selected.has('fulltext')) {
    await clearFeatureDirectory(fileVisitor, FULLTEXT_TRANSLATE_DIR)
  }
  if (selected.has('spineTexts')) {
    await clearFeatureDirectory(fileVisitor, SPINE_TEXTS_DIR)
  }
  if (selected.has('tts')) {
    await clearFeatureDirectory(fileVisitor, TTS_CACHE_DIR)
  }
  if (selected.has('fonts')) {
    await clearImportedFonts(fileVisitor)
  }
  if (selected.has('collectedImages')) {
    await clearFeatureDirectory(fileVisitor, COLLECTED_IMAGES_DIR)
  }
  abandonInflightScan()
  notifyAppCacheChange()
}
