import { composeRemoteCachePath } from '@/cache/remoteCachePath'
import type { IFileVisitor } from '@/fileVisitor'
import type { Resource } from '../types'

export type CoverCacheVisitor = Pick<
  IFileVisitor,
  'supportFileSystem' | 'exists' | 'getFileLength' | 'deleteFile' | 'getCacheDirectory'
>

/** simpleIds whose cache was created for a cover and has not been opened. */
const coverOnlyCaches = new Set<string>()
/**
 * Opens that started before the cover noticed a missing cache.
 * Prevents the cover from marking a book the reader is already opening.
 */
const openedCaches = new Set<string>()

const cacheId = (simpleId: string | undefined) => simpleId?.trim() ?? ''

/** The reader is about to open this book, so its cache must stay. */
export const keepCoverCache = (simpleId: string | undefined) => {
  const id = cacheId(simpleId)
  if (!id) {
    return
  }
  openedCaches.add(id)
  coverOnlyCaches.delete(id)
}

export const hasUsableRemoteCache = async (
  resource: Pick<Resource, 'simpleId' | 'extension' | 'size'>,
  visitor?: Pick<CoverCacheVisitor, 'supportFileSystem' | 'exists' | 'getFileLength' | 'getCacheDirectory'>,
) => {
  if (!visitor?.supportFileSystem?.()) {
    return false
  }
  const cachePath = await composeRemoteCachePath(visitor, {
    simpleId: resource.simpleId,
    extension: resource.extension,
  })
  if (!cachePath || !(await visitor.exists(cachePath))) {
    return false
  }
  let length = 0
  try {
    length = await visitor.getFileLength(cachePath)
  } catch {
    return false
  }
  const expected = resource.size
  if (typeof expected === 'number' && Number.isFinite(expected) && expected > 0) {
    return length === expected
  }
  return length > 0
}

/** Remember a cover download when the reading cache is not already usable. */
export const noteMissingCoverCache = async (
  resource: Pick<Resource, 'simpleId' | 'extension' | 'size'>,
  visitor?: CoverCacheVisitor,
) => {
  const id = cacheId(resource.simpleId)
  if (!id || openedCaches.has(id)) {
    return
  }
  try {
    if (await hasUsableRemoteCache(resource, visitor)) {
      return
    }
  } catch {
    // A missing visitor still means there is no cache to keep.
  }
  if (openedCaches.has(id)) {
    return
  }
  coverOnlyCaches.add(id)
}

/** After the cover parser is closed, drop a cache the reader never claimed. */
export const finishCoverOnlyCache = async (
  resource: Pick<Resource, 'simpleId' | 'extension'>,
  visitor?: CoverCacheVisitor,
) => {
  const id = cacheId(resource.simpleId)
  if (!id) {
    return
  }
  let cachePath = ''
  try {
    cachePath = await composeRemoteCachePath(visitor, {
      simpleId: id,
      extension: resource.extension,
    })
  } catch {
    cachePath = ''
  }
  const disposable = coverOnlyCaches.delete(id)
  if (!disposable || openedCaches.has(id) || !cachePath || !visitor) {
    return
  }
  try {
    await visitor.deleteFile(cachePath)
  } catch {
    // The cover download may not have stored a file.
  }
}

/** Tests reset the in-memory flags so cases do not share a book. */
export const resetCoverOnlyCache = () => {
  coverOnlyCaches.clear()
  openedCaches.clear()
}
