import { getHostContext, hasHostContext } from '@/hostContext'
import { composeRemoteCachePath } from '@/reader/remoteCachePath'
import { FULLTEXT_TRANSLATE_DIR } from '@/fulltext-translate/cache'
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

export const IMPORTED_FONT_DIR = 'fonts/imported'

export type AppCacheItemId = 'fulltext' | 'spineTexts' | 'cacheFolder' | 'fonts' | 'books' | 'collectedImages'

export type AppCacheItem = {
  id: AppCacheItemId
  size: number
  isSafe: boolean
}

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

const listLocalBookPaths = async (): Promise<string[]> => {
  const { account, storage } = getHostContext()
  const ownerId = await account.getOwnerId()
  const resources = await storage.resource.list(ownerId)
  const paths = new Set<string>()
  for (const resource of resources) {
    if (typeof resource.handle === 'string' && resource.handle) {
      paths.add(resource.handle)
    }
    const cachePath = await composeRemoteCachePath({
      simpleId: resource.simpleId,
      extension: resource.extension,
    })
    if (cachePath) {
      paths.add(cachePath)
    }
  }
  return [...paths]
}

const partPathFor = (path: string) => (path.endsWith('.part') ? path : `${path}.part`)

const sumBookFileSize = async (fileVisitor: IFileVisitor, paths: string[]): Promise<number> => {
  let total = 0
  for (const path of paths) {
    try {
      total += await fileVisitor.getFileLength(path)
    } catch {
      // Skip missing files.
    }
    try {
      total += await fileVisitor.getFileLength(partPathFor(path))
    } catch {
      // An unfinished download fragment is optional.
    }
  }
  return total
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
  const cacheDir = (await fileVisitor.getCacheDirectory())?.trim() ?? ''
  const bookPaths = await listLocalBookPaths()
  const items: AppCacheItem[] = [
    {
      id: 'fulltext',
      size: await safeDirectorySize(fileVisitor, FULLTEXT_TRANSLATE_DIR),
      isSafe: true,
    },
    {
      id: 'spineTexts',
      size: await safeDirectorySize(fileVisitor, SPINE_TEXTS_DIR),
      isSafe: true,
    },
  ]
  if (cacheDir) {
    items.push({
      id: 'cacheFolder',
      size: await safeDirectorySize(fileVisitor, cacheDir),
      isSafe: true,
    })
  }
  items.push(
    {
      id: 'fonts',
      size: await safeDirectorySize(fileVisitor, IMPORTED_FONT_DIR),
      isSafe: false,
    },
    {
      id: 'books',
      size: await sumBookFileSize(fileVisitor, bookPaths),
      isSafe: false,
    },
    {
      id: 'collectedImages',
      size: await safeDirectorySize(fileVisitor, COLLECTED_IMAGES_DIR),
      isSafe: false,
    },
  )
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
  await safeDeleteDirectory(fileVisitor, IMPORTED_FONT_DIR)
  const { storage } = getHostContext()
  await storage.kv.dropTable(IMPORTED_FONTS_TABLE)
  const current = await loadCurrentFontRecord(storage.kv)
  if (current?.source === 'imported') {
    await storage.kv.delete(FONTS_TABLE, CURRENT_FONT_KEY)
  }
}

const clearLocalBookFiles = async (fileVisitor: IFileVisitor): Promise<void> => {
  const paths = await listLocalBookPaths()
  for (const path of paths) {
    for (const target of [path, partPathFor(path)]) {
      try {
        await fileVisitor.deleteFile(target)
      } catch {
        // Skip files that are already gone.
      }
    }
  }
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
  if (selected.has('books') || selected.has('cacheFolder')) {
    abortRemoteDownloads()
  }
  if (selected.has('fulltext')) {
    await safeDeleteDirectory(fileVisitor, FULLTEXT_TRANSLATE_DIR)
  }
  if (selected.has('spineTexts')) {
    await safeDeleteDirectory(fileVisitor, SPINE_TEXTS_DIR)
  }
  if (selected.has('cacheFolder')) {
    const cacheDir = (await fileVisitor.getCacheDirectory())?.trim() ?? ''
    await safeDeleteDirectory(fileVisitor, cacheDir)
  }
  if (selected.has('fonts')) {
    await clearImportedFonts(fileVisitor)
  }
  if (selected.has('books')) {
    await clearLocalBookFiles(fileVisitor)
  }
  if (selected.has('collectedImages')) {
    await safeDeleteDirectory(fileVisitor, COLLECTED_IMAGES_DIR)
  }
  abandonInflightScan()
  notifyAppCacheChange()
}
