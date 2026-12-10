import { describe, expect, it } from 'vitest'
import { formatCatalogCover } from '@/mediaTypes/formatCatalog'

describe('formatCatalogCover', () => {
  it('maps known book extensions to their no-cover images', () => {
    expect(formatCatalogCover('.epub')).toBe('images/epub-no-cover.jpg')
    expect(formatCatalogCover('PDF')).toBe('images/pdf-no-cover.jpg')
    expect(formatCatalogCover('.mobi')).toBe('images/mobi-no-cover.jpg')
    expect(formatCatalogCover('.fb2')).toBe('images/fb2-no-cover.jpg')
    expect(formatCatalogCover('.azw3')).toBe('images/azw3-no-cover.jpg')
    expect(formatCatalogCover('.txt')).toBe('images/txt-no-cover.jpg')
  })

  it('falls back to no-cover.jpg for unknown extensions', () => {
    expect(formatCatalogCover('.html')).toBe('images/no-cover.jpg')
    expect(formatCatalogCover('')).toBe('images/no-cover.jpg')
  })
})
