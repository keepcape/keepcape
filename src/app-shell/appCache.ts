import type { IFileVisitor } from '@/fileVisitor'
import { getHostContext, hasHostContext } from '@/hostContext'
import { createAppCache, type IAppCache } from '@/cache'
import type { AppCacheItem, CacheFeatureId } from '@/cache'
import { registerAppCacheFeatures } from './registerCacheFeatures'

export type { AppCacheItem, CacheFeatureId as AppCacheItemId }

export type AppCachePorts = {
  fileVisitor: IFileVisitor
  storage: Parameters<typeof createAppCache>[0]['storage']
  events?: Parameters<typeof createAppCache>[0]['events']
}

let installed: IAppCache | undefined
let boundVisitor: IFileVisitor | undefined

export const bindAppCache = (ports: AppCachePorts) => {
  if (installed && boundVisitor === ports.fileVisitor) {
    return installed
  }
  installed?.dispose()
  const cache = createAppCache(ports)
  registerAppCacheFeatures(cache)
  installed = cache
  boundVisitor = ports.fileVisitor
  return cache
}

const ensureAppCache = () => {
  if (!hasHostContext()) {
    return undefined
  }
  const host = getHostContext()
  return bindAppCache({
    fileVisitor: host.fileVisitor,
    storage: host.storage,
    events: host.events,
  })
}

export const canUseAppCache = () => hasHostContext() && getHostContext().fileVisitor.supportFileSystem()

export const getAppCacheSnapshot = () => installed?.getSnapshot() ?? null

export const subscribeAppCacheChange = (listener: () => void) => {
  const cache = ensureAppCache()
  if (!cache) {
    return () => undefined
  }
  return cache.subscribe(listener)
}

export const invalidateAppCacheItems = () => {
  installed?.markBytesStale()
}

export const listAppCacheItems = async (refresh = false): Promise<AppCacheItem[]> => {
  const cache = ensureAppCache()
  if (!cache) {
    return []
  }
  return cache.list(refresh)
}

export const getAppCacheTotalSize = async (refresh = false): Promise<number> => {
  const items = await listAppCacheItems(refresh)
  return items.reduce((sum, item) => sum + item.size, 0)
}

export const clearAppCacheItems = async (ids: CacheFeatureId[]): Promise<void> => {
  if (!canUseAppCache() || ids.length === 0) {
    return
  }
  const cache = ensureAppCache()
  if (!cache) {
    return
  }
  await cache.clear(ids)
}
