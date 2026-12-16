import type { CacheFeatureId, ICacheFeature } from './ICacheFeature'

export type AppCacheItem = {
  id: CacheFeatureId
  size: number
  isSafe: boolean
}

export interface IAppCache {
  register: (feature: ICacheFeature) => void
  list: (refresh?: boolean) => Promise<AppCacheItem[]>
  clear: (ids: readonly CacheFeatureId[]) => Promise<void>
  subscribe: (listener: () => void) => () => void
  getSnapshot: () => AppCacheItem[] | null
  markBytesStale: () => void
  dispose: () => void
}
