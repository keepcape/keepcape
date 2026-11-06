import { describe, expect, it, vi } from 'vitest'
import { readTabCover } from '@/tabs'

describe('readTabCover', () => {
  it('returns undefined when the reader has no file parser', async () => {
    await expect(readTabCover(null)).resolves.toBeUndefined()
    await expect(readTabCover({} as never)).resolves.toBeUndefined()
  })

  it('returns the cover buffer from the file parser', async () => {
    const bytes = new Uint8Array([1, 2, 3])
    const reader = {
      getFileParser: vi.fn(() => ({
        getCover: vi.fn(async () => new Blob([bytes], { type: 'image/jpeg' })),
      })),
    }

    const cover = await readTabCover(reader as never)
    expect(cover).toBeInstanceOf(ArrayBuffer)
    expect(new Uint8Array(cover as ArrayBuffer)).toEqual(bytes)
  })

  it('ignores an empty cover blob', async () => {
    const reader = {
      getFileParser: vi.fn(() => ({
        getCover: vi.fn(async () => new Blob()),
      })),
    }

    await expect(readTabCover(reader as never)).resolves.toBeUndefined()
  })
})
