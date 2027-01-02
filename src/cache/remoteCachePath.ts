import type { IFileVisitor } from '@/fileVisitor/IFileVisitor'
import {
  CACHE_ROOT_DIR,
  COVERS_ROOT_DIR,
  isCoverPath,
  isLibraryBookPath,
  joinCachePath,
  LIBRARY_ROOT_DIR,
  placeInCache,
} from '@/lib/cachePath'
import { BOOKS_CACHE_DIR } from './booksCache'

export { BOOKS_CACHE_DIR } from './booksCache'
export {
  CACHE_ROOT_DIR,
  COVERS_ROOT_DIR,
  isCoverPath,
  isLibraryBookPath,
  LIBRARY_ROOT_DIR,
  placeInCache,
}
export { joinCachePath as joinRemoteCachePath }

const storagePath = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '')

/** A downloaded book file that can be fetched again. */
export const isCacheBookPath = (path: string) =>
  /(^|\/)keepcape\/cache\/books(\/|$)/i.test(storagePath(path))

type CachePathVisitor = Pick<IFileVisitor, 'getCacheDirectory'> &
  Partial<Pick<IFileVisitor, 'exists' | 'moveFile' | 'createDirectory'>>

const parentPath = (path: string) => {
  const index = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return index > 0 ? path.slice(0, index) : ''
}

const relocateLegacyFile = async (visitor: CachePathVisitor, legacy: string, next: string) => {
  if (!legacy || !next || legacy === next) {
    return
  }
  if (typeof visitor.exists !== 'function' || typeof visitor.moveFile !== 'function') {
    return
  }
  try {
    if ((await visitor.exists(next)) || !(await visitor.exists(legacy))) {
      return
    }
    const parent = parentPath(next)
    if (parent) {
      await visitor.createDirectory?.(parent).catch(() => undefined)
    }
    await visitor.moveFile(legacy, next)
  } catch {
    // The new path is still the place new bytes are written.
  }
}

/** Windows file names reject these. A provisional id such as `googledrive:file` includes a colon. */
// eslint-disable-next-line no-control-regex -- strip C0 controls that Windows file names reject
const ILLEGAL_FILE_NAME = /[<>:"/\\|?*\u0000-\u001f]/g
const MAX_CACHE_NAME = 180

const cacheToken = (value: string) => {
  let hash = 5381
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(index)) >>> 0
  }
  return hash.toString(16)
}

const safeCacheName = (name: string) => name.replace(ILLEGAL_FILE_NAME, '_').toLowerCase()

export const remoteCacheFileName = (input: {
  simpleId?: string
  extension?: string
  fallbackName?: string
}) => {
  const id = input.simpleId?.trim() || ''
  const extension = input.extension?.trim() || ''
  const raw = `${id}${extension}` || input.fallbackName || ''
  const fileName = safeCacheName(raw)
  if (!fileName) {
    return ''
  }
  if (fileName.length <= MAX_CACHE_NAME) {
    return fileName
  }
  const token = cacheToken(raw.toLowerCase())
  const ext = safeCacheName(extension)
  const headLength = Math.max(1, MAX_CACHE_NAME - token.length - ext.length - 1)
  return `${fileName.slice(0, headLength)}_${token}${ext}`
}

export const composeRemoteCachePath = async (
  visitor: CachePathVisitor | undefined,
  input: {
    simpleId?: string
    extension?: string
    fallbackName?: string
  },
) => {
  const fileName = remoteCacheFileName(input)
  if (!fileName) {
    return ''
  }
  if (!visitor) {
    return joinCachePath(BOOKS_CACHE_DIR, fileName)
  }
  const cacheDir = (await visitor.getCacheDirectory())?.trim() ?? ''
  const legacy = joinCachePath(cacheDir, fileName)
  const next = joinCachePath(joinCachePath(cacheDir, BOOKS_CACHE_DIR), fileName)
  await relocateLegacyFile(visitor, legacy, next)
  await relocateLegacyFile(visitor, `${legacy}.part`, `${next}.part`)
  return next
}
