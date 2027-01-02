import { describe, expect, it, vi } from 'vitest'
import { CoverExtractQueue } from '@/bookshelf/cover/CoverExtractQueue'
import {
  applyCoverExtractError,
  COVER_EXTRACT_MAX_ERRORS,
  displayCoverSrc,
  isExtractingCover,
  needsCoverExtract,
  needsResourceExtract,
} from '@/resource'

describe('cover extract status', () => {
  it('treats missing status as pending until done or failed', () => {
    expect(needsCoverExtract({})).toBe(true)
    expect(needsCoverExtract({ coverStatus: 'pending', coverErrorCount: 2 })).toBe(true)
    expect(needsCoverExtract({ coverStatus: 'done' })).toBe(false)
    expect(needsCoverExtract({ coverStatus: 'failed', coverErrorCount: 3 })).toBe(false)
  })

  it('does not extract a cover when a remote CDN cover is already present', () => {
    expect(needsCoverExtract({ remoteCover: 'https://cdn.example/cover.jpg' })).toBe(false)
    expect(
      needsCoverExtract({
        coverStatus: 'pending',
        remoteCover: '  https://cdn.example/cover.jpg  ',
      }),
    ).toBe(false)
    expect(needsCoverExtract({ coverStatus: 'pending', remoteCover: '  ' })).toBe(true)
  })

  it('extracts metadata when cover is already done but author is missing', () => {
    expect(needsResourceExtract({ coverStatus: 'done' })).toBe(true)
    expect(needsResourceExtract({ coverStatus: 'done', author: '' })).toBe(false)
    expect(needsResourceExtract({ coverStatus: 'done', author: 'Jane' })).toBe(false)
    expect(needsResourceExtract({ remoteCover: 'https://cdn.example/cover.jpg' })).toBe(true)
    expect(
      needsResourceExtract({ remoteCover: 'https://cdn.example/cover.jpg', author: '' }),
    ).toBe(false)
  })

  it('marks failed after three errors', () => {
    expect(applyCoverExtractError(0)).toEqual({ coverErrorCount: 1, coverStatus: 'pending' })
    expect(applyCoverExtractError(1)).toEqual({ coverErrorCount: 2, coverStatus: 'pending' })
    expect(applyCoverExtractError(2)).toEqual({
      coverErrorCount: COVER_EXTRACT_MAX_ERRORS,
      coverStatus: 'failed',
    })
    expect(needsCoverExtract(applyCoverExtractError(2))).toBe(false)
  })

  it('prefers a custom cover', () => {
    expect(displayCoverSrc({ cover: 'data:a', customCover: 'data:b' })).toBe('data:b')
    expect(displayCoverSrc({ cover: 'data:a' })).toBe('data:a')
    expect(displayCoverSrc({ cover: 'keepcape/covers/abc' })).toBe('')
    expect(displayCoverSrc(undefined)).toBe('')
  })

  it('shows extracting state only for the book currently in the queue', () => {
    expect(isExtractingCover({ simpleId: 'a' }, 'a')).toBe(true)
    expect(isExtractingCover({ simpleId: 'b' }, 'a')).toBe(false)
    expect(isExtractingCover({ simpleId: 'a' }, '')).toBe(false)
  })
})

describe('CoverExtractQueue', () => {
  it('runs a prioritized visible item before remaining background items', async () => {
    const order: string[] = []
    const current: Array<string | undefined> = []
    const queue = new CoverExtractQueue<{ simpleId: string }>(
      (item) => item.simpleId,
      () => true,
      async (item) => {
        order.push(item.simpleId)
        expect(queue.getCurrentKey()).toBe(item.simpleId)
        await new Promise((resolve) => setTimeout(resolve, 5))
      },
      (key) => {
        current.push(key)
      },
    )
    queue.enqueue([{ simpleId: 'a' }, { simpleId: 'b' }, { simpleId: 'c' }])
    queue.prioritize({ simpleId: 'c' })
    await vi.waitFor(() => {
      expect(order).toEqual(['a', 'c', 'b'])
    })
    expect(current).toEqual(['a', undefined, 'c', undefined, 'b', undefined])
  })

  it('drops cancelled pending items and ignores the in-flight result', async () => {
    const order: string[] = []
    const releaseById = new Map<string, () => void>()
    const queue = new CoverExtractQueue<{ simpleId: string }>(
      (item) => item.simpleId,
      () => true,
      async (item) => {
        order.push(`start:${item.simpleId}`)
        await new Promise<void>((resolve) => {
          releaseById.set(item.simpleId, resolve)
        })
        if (queue.isCancelled(item.simpleId)) {
          return
        }
        order.push(`done:${item.simpleId}`)
      },
    )
    queue.enqueue([{ simpleId: 'a' }, { simpleId: 'b' }, { simpleId: 'c' }])
    await vi.waitFor(() => {
      expect(order).toEqual(['start:a'])
    })
    expect(queue.getPendingKeys()).toEqual(['b', 'c'])
    queue.cancel(['a', 'b'])
    expect(queue.isCancelled('a')).toBe(true)
    expect(queue.getPendingKeys()).toEqual(['c'])
    releaseById.get('a')?.()
    await vi.waitFor(() => {
      expect(order).toEqual(['start:a', 'start:c'])
    })
    releaseById.get('c')?.()
    await vi.waitFor(() => {
      expect(order).toEqual(['start:a', 'start:c', 'done:c'])
    })
    expect(queue.isCancelled('a')).toBe(false)
    expect(queue.getCurrentKey()).toBeUndefined()
  })
})
