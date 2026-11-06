import { describe, expect, it } from 'vitest'
import { CoverCache } from '@/bookshelf/cover/CoverCache'

describe('CoverCache', () => {
  it('evicts the least recently used cover when over the limit', () => {
    const cache = new CoverCache(2)
    cache.set('a', 'src-a')
    cache.set('b', 'src-b')
    cache.touch('a')
    cache.set('c', 'src-c')
    expect(cache.has('a')).toBe(true)
    expect(cache.has('b')).toBe(false)
    expect(cache.get('c')).toBe('src-c')
    expect(cache.size).toBe(2)
  })

  it('lets reserve keep a visible slot so a later extract can fill it', () => {
    const cache = new CoverCache(2)
    cache.reserve('visible')
    cache.set('other', 'src-other')
    expect(cache.has('visible')).toBe(true)
    cache.set('visible', 'src-visible')
    expect(cache.get('visible')).toBe('src-visible')
    expect(cache.size).toBe(2)
  })

  it('deletes and clears entries', () => {
    const cache = new CoverCache()
    cache.set('a', 'src-a')
    cache.delete('a')
    expect(cache.has('a')).toBe(false)
    cache.set('b', 'src-b')
    cache.clear()
    expect(cache.size).toBe(0)
  })

  it('does not evict or clear a pinned cover', () => {
    const cache = new CoverCache(2)
    cache.set('detail', 'src-detail')
    cache.pin('detail')
    cache.set('b', 'src-b')
    cache.set('c', 'src-c')
    expect(cache.get('detail')).toBe('src-detail')
    expect(cache.has('b')).toBe(false)
    expect(cache.get('c')).toBe('src-c')
    cache.clear()
    expect(cache.get('detail')).toBe('src-detail')
    expect(cache.has('c')).toBe(false)
    expect(cache.isPinned('detail')).toBe(true)
  })
})
