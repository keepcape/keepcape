import { describe, expect, it, vi } from 'vitest'
import {
  dropClosedPooledBitmaps,
  findPooledImage,
  isClosedImageBitmap,
  readUsablePooledImage,
  reloadPageForImage,
} from '@/mediaTypes/pdf/image/PdfImageExtractor'

const fakeBitmap = (width: number, height: number) => {
  class FakeBitmap {
    width = width
    height = height
    close = vi.fn()
  }
  return FakeBitmap
}

describe('pooled pdf images', () => {
  it('finds a re-decoded image by its stable pdf ref', () => {
    const FakeBitmap = fakeBitmap(20, 10)
    vi.stubGlobal('ImageBitmap', FakeBitmap)
    const bitmap = new FakeBitmap()
    const store = new Map<string, unknown>([['img_p0_9_10R', bitmap]])
    const pool = {
      has: (id: string) => store.has(id),
      get: (id: string) => store.get(id),
      delete: (id: string) => store.delete(id),
      [Symbol.iterator]: () => store.entries(),
    }
    expect(findPooledImage(pool, 'img_p0_1_10R')).toEqual({
      data: bitmap,
      objId: 'img_p0_9_10R',
    })
    expect(findPooledImage(pool, 'img_p0_1_11R')).toBeNull()
    vi.unstubAllGlobals()
  })

  it('reads a pooled image by object id and leaves it in the pool', () => {
    const FakeBitmap = fakeBitmap(20, 10)
    vi.stubGlobal('ImageBitmap', FakeBitmap)
    const bitmap = new FakeBitmap()
    const pool = {
      has: () => true,
      get: () => bitmap,
      delete: vi.fn(() => true),
    }
    expect(readUsablePooledImage(pool, 'img_p0_1')).toBe(bitmap)
    expect(pool.delete).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('reports a closed bitmap without removing it from the pool', () => {
    const FakeBitmap = fakeBitmap(0, 0)
    vi.stubGlobal('ImageBitmap', FakeBitmap)
    const closed = new FakeBitmap()
    const pool = {
      has: () => true,
      get: () => closed,
      delete: vi.fn(() => true),
    }
    expect(isClosedImageBitmap(closed)).toBe(true)
    expect(readUsablePooledImage(pool, 'img_1')).toBeNull()
    expect(pool.delete).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('drops closed bitmaps before the page cache is reset', () => {
    const FakeBitmap = fakeBitmap(0, 0)
    vi.stubGlobal('ImageBitmap', FakeBitmap)
    const closed = new FakeBitmap()
    const store = new Map<string, unknown>([['img_1', closed]])
    const pool = {
      has: (id: string) => store.has(id),
      get: (id: string) => store.get(id),
      delete: (id: string) => store.delete(id),
      [Symbol.iterator]: () => store.entries(),
    }
    dropClosedPooledBitmaps(pool)
    expect(store.has('img_1')).toBe(false)
    vi.unstubAllGlobals()
  })

  it('renders again only after the page cache resets', async () => {
    const order: string[] = []
    const rendered = await reloadPageForImage(
      {
        cleanup: () => {
          order.push('cleanup')
          return true
        },
      },
      () => {
        order.push('drop')
      },
      async () => {
        order.push('render')
      },
    )
    expect(rendered).toBe(true)
    expect(order).toEqual(['drop', 'cleanup', 'render'])
  })

  it('does not render when the page cache is still in use', async () => {
    const render = vi.fn(async () => undefined)
    const rendered = await reloadPageForImage(
      { cleanup: () => false },
      () => undefined,
      render,
    )
    expect(rendered).toBe(false)
    expect(render).not.toHaveBeenCalled()
  })
})
