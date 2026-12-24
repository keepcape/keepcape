import type { IFileVisitor } from '@/fileVisitor'
import { createAppCache, type IAppCache } from '@/cache'
import type { AppCacheItem, CacheFeatureId } from '@/cache'
import { registerAppCacheFeatures } from './registerCacheFeatures'

export type { AppCacheItem, CacheFeatureId as AppCacheItemId }

export type AppCachePorts = {
  fileVisitor: IFileVisitor
  storage: Parameters<typeof createAppCache>[0]['storage']
  events?: Parameters<typeof createAppCache>[0]['events']
}

export const createBoundAppCache = (ports: AppCachePorts): IAppCache => {
  const cache = createAppCache(ports)
  registerAppCacheFeatures(cache)
  return cache
}

export const canUseAppCache = (fileVisitor?: IFileVisitor) =>
  Boolean(fileVisitor?.supportFileSystem())

export const getAppCacheSnapshot = (cache?: IAppCache) => cache?.getSnapshot() ?? null

export const subscribeAppCacheChange = (cache: IAppCache | undefined, listener: () => void) => {
  if (!cache) {
    return () => undefined
  }
  return cache.subscribe(listener)
}

export const invalidateAppCacheItems = (cache?: IAppCache) => {
  cache?.markBytesStale()
}

export const listAppCacheItems = async (
  cache: IAppCache | undefined,
  refresh = false,
): Promise<AppCacheItem[]> => {
  if (!cache) {
    return []
  }
  return cache.list(refresh)
}

export const getAppCacheTotalSize = async (cache: IAppCache | undefined, refresh = false): Promise<number> => {
  const items = await listAppCacheItems(cache, refresh)
  return items.reduce((sum, item) => sum + item.size, 0)
}

export const clearAppCacheItems = async (
  cache: IAppCache | undefined,
  fileVisitor: IFileVisitor | undefined,
  ids: CacheFeatureId[],
): Promise<void> => {
  if (!canUseAppCache(fileVisitor) || ids.length === 0 || !cache) {
    return
  }
  await cache.clear(ids)
}
