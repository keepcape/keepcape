import type { IEventEmitter } from '@foxycape/core/kernal'
import type { IFileVisitor } from '@/fileVisitor/IFileVisitor'
import type { IKVStorage } from '@/storage/IKVStorage'
import { cacheDirectorySize, deleteCacheDirectory } from './cacheDirectory'
import { resolveCachePath } from './cachePath'
import { CacheEventNames } from './CacheEventNames'
import type { AppCacheItem, IAppCache } from './IAppCache'
import type { CacheFeatureContext, CacheFeatureId, ICacheFeature } from './ICacheFeature'

export type AppCachePorts = {
  fileVisitor: IFileVisitor
  storage: { kv: IKVStorage }
  events?: Pick<IEventEmitter, 'on' | 'off'>
}

const clearOrder: CacheFeatureId[] = [
  'books',
  'fulltext',
  'spineTexts',
  'tts',
  'fonts',
  'collectedImages',
]

export const createAppCache = (ports: AppCachePorts): IAppCache => {
  const features: ICacheFeature[] = []
  let cachedItems: AppCacheItem[] | null = null
  let inflight: Promise<AppCacheItem[]> | null = null
  let scanToken = 0
  const listeners = new Set<() => void>()

  const notify = () => {
    for (const listener of listeners) {
      listener()
    }
  }

  const abandonInflightScan = () => {
    scanToken += 1
    inflight = null
  }

  const context = (): CacheFeatureContext => ({
    fileVisitor: ports.fileVisitor,
    storage: ports.storage,
    resolvePath: (relative) => resolveCachePath(ports.fileVisitor, relative),
  })

  const commit = (token: number, items: AppCacheItem[]) => {
    if (token !== scanToken) {
      return items
    }
    cachedItems = items
    return cachedItems
  }

  const load = async (token: number): Promise<AppCacheItem[]> => {
    if (!ports.fileVisitor.supportFileSystem()) {
      return commit(token, [])
    }
    const current = context()
    const items: AppCacheItem[] = []
    for (const feature of features) {
      const size = feature.measure
        ? await feature.measure(current)
        : await cacheDirectorySize(ports.fileVisitor, await current.resolvePath(feature.relative))
      items.push({
        id: feature.id,
        size,
        isSafe: feature.isSafe,
      })
    }
    return commit(
      token,
      items.filter((item) => item.size > 0),
    )
  }

  const markBytesStale = () => {
    cachedItems = null
    abandonInflightScan()
    notify()
  }

  const onBytesChanged = () => {
    markBytesStale()
  }

  if (ports.events) {
    ports.events.on(CacheEventNames.BytesChanged, onBytesChanged)
  }

  const cache: IAppCache = {
    register: (feature) => {
      const index = features.findIndex((item) => item.id === feature.id)
      if (index >= 0) {
        features[index] = feature
        return
      }
      features.push(feature)
    },
    getSnapshot: () => cachedItems,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    markBytesStale,
    list: async (refresh = false) => {
      if (inflight && !refresh) {
        return inflight
      }
      if (!refresh && cachedItems) {
        return cachedItems
      }
      const token = ++scanToken
      const request = load(token).finally(() => {
        if (inflight === request) {
          inflight = null
        }
      })
      inflight = request
      return request
    },
    clear: async (ids) => {
      if (!ports.fileVisitor.supportFileSystem() || ids.length === 0) {
        return
      }
      const selected = new Set(ids)
      cachedItems = (cachedItems ?? []).filter((item) => !selected.has(item.id))
      abandonInflightScan()
      notify()
      const current = context()
      for (const id of clearOrder) {
        if (!selected.has(id)) {
          continue
        }
        const feature = features.find((item) => item.id === id)
        if (!feature) {
          continue
        }
        if (feature.clear) {
          await feature.clear(current)
          continue
        }
        await deleteCacheDirectory(ports.fileVisitor, await current.resolvePath(feature.relative))
      }
      abandonInflightScan()
      notify()
    },
    dispose: () => {
      ports.events?.off(CacheEventNames.BytesChanged, onBytesChanged)
      listeners.clear()
    },
  }

  return cache
}
