import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const cacheState = vi.hoisted(() => ({
  items: null as Array<{ id: string; size: number; isSafe: boolean }> | null,
  nextItems: [] as Array<{ id: string; size: number; isSafe: boolean }>,
  resolveLoad: null as ((items: Array<{ id: string; size: number; isSafe: boolean }>) => void) | null,
  listeners: new Set<() => void>(),
}))

vi.mock('@/i18n', () => ({
  useLocale: () => ({
    t: (_key: string, fallback: string) => fallback,
    language: ref('en-US'),
  }),
}))

vi.mock('@/app-shell/appCache', () => ({
  canUseAppCache: () => true,
  getAppCacheSnapshot: () => cacheState.items,
  subscribeAppCacheChange: (_cache: unknown, listener: () => void) => {
    cacheState.listeners.add(listener)
    return () => {
      cacheState.listeners.delete(listener)
    }
  },
  listAppCacheItems: (_cache?: unknown, _refresh?: boolean) =>
    new Promise<Array<{ id: string; size: number; isSafe: boolean }>>((resolve) => {
      cacheState.resolveLoad = (items) => {
        cacheState.items = items
        resolve(items)
      }
    }),
}))

import { useAppAppearance } from '@/components/app-shell/useAppAppearance'

describe('useAppAppearance cache size', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    cacheState.items = null
    cacheState.nextItems = []
    cacheState.resolveLoad = null
    cacheState.listeners.clear()
  })

  it('shows the last snapshot while a refresh is in flight', async () => {
    cacheState.items = [{ id: 'fulltext', size: 1024, isSafe: true }]
    const appearance = useAppAppearance()
    const previous = appearance.cacheSizeLabel.value
    expect(previous).toBeTruthy()

    const pending = appearance.refreshCacheSize()
    expect(appearance.isCacheSizeLoading.value).toBe(true)
    expect(appearance.cacheSizeLabel.value).toBe(previous)

    cacheState.resolveLoad?.([{ id: 'fulltext', size: 2048, isSafe: true }])
    await pending
    expect(appearance.isCacheSizeLoading.value).toBe(false)
    expect(appearance.cacheSizeLabel.value).toBeTruthy()
    expect(appearance.cacheSizeLabel.value).not.toBe(previous)
  })

  it('updates the displayed size immediately when cache items are cleared', () => {
    cacheState.items = [
      { id: 'fulltext', size: 1024, isSafe: true },
      { id: 'books', size: 4096, isSafe: false },
    ]
    const appearance = useAppAppearance()
    const previous = appearance.cacheSizeLabel.value
    expect(previous).toBeTruthy()

    cacheState.items = [{ id: 'books', size: 4096, isSafe: false }]
    for (const listener of cacheState.listeners) {
      listener()
    }
    expect(appearance.cacheSizeLabel.value).toBeTruthy()
    expect(appearance.cacheSizeLabel.value).not.toBe(previous)
  })
})
