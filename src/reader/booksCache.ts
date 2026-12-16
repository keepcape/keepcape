import { deleteCacheDirectory, type ICacheFeature } from '@/cache'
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
