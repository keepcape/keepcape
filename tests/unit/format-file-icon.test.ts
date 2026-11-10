import { describe, expect, it } from 'vitest'
import { formatFileIconPath } from '@/bookshelf/bookExtensions'

describe('formatFileIconPath', () => {
  it('maps known book suffixes to icons', () => {
    expect(formatFileIconPath('Story.PDF')).toBe('images/pdf.png')
    expect(formatFileIconPath('Story.epub')).toBe('images/epub.png')
    expect(formatFileIconPath('Story.azw3')).toBe('images/azw3.svg')
    expect(formatFileIconPath('Story.mobi')).toBe('images/mobi.svg')
    expect(formatFileIconPath('Story.fb2')).toBe('images/fb2.svg')
    expect(formatFileIconPath('Story.txt')).toBe('images/txt.svg')
  })

  it('leaves other suffixes without an icon', () => {
    expect(formatFileIconPath('Page.html')).toBe('')
    expect(formatFileIconPath('Notes')).toBe('')
  })
})
