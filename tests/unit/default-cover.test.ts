import { describe, expect, it } from 'vitest'
import { defaultCoverPath } from '@/bookshelf/defaultCover'

describe('defaultCoverPath', () => {
  it('maps known book extensions to their no-cover images', () => {
    expect(defaultCoverPath('.epub')).toBe('images/epub-no-cover.jpg')
    expect(defaultCoverPath('PDF')).toBe('images/pdf-no-cover.jpg')
    expect(defaultCoverPath('.mobi')).toBe('images/mobi-no-cover.jpg')
    expect(defaultCoverPath('.fb2')).toBe('images/fb2-no-cover.jpg')
    expect(defaultCoverPath('.azw3')).toBe('images/azw3-no-cover.jpg')
    expect(defaultCoverPath('.txt')).toBe('images/txt-no-cover.jpg')
  })

  it('falls back to no-cover.jpg for unknown extensions', () => {
    expect(defaultCoverPath('.html')).toBe('images/no-cover.jpg')
    expect(defaultCoverPath('')).toBe('images/no-cover.jpg')
  })
})
