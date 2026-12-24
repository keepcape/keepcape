import { deleteCacheDirectory } from './cacheDirectory'
import type { ICacheFeature } from './ICacheFeature'
import { abortRemoteDownloads } from './remoteDownloadSession'

export const BOOKS_CACHE_DIR = 'books'

export const booksCacheFeature: ICacheFeature = {
  id: 'books',
  relative: BOOKS_CACHE_DIR,
  isSafe: true,
  clear: async ({ fileVisitor, resolvePath }) => {
    abortRemoteDownloads()
    await deleteCacheDirectory(fileVisitor, await resolvePath(BOOKS_CACHE_DIR))
  },
}
