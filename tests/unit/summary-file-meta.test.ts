import { describe, expect, it } from 'vitest'
import { summaryFileMeta } from '@/ai/summary/getSegmentSummaryGenerator'
import { createOpenOptions } from '@/reader/openSource'

const shelf = { fileName: 'Book.epub', extension: '.epub', size: 12 }

const cloudUrls = [
  ['google drive', 'https://www.googleapis.com/drive/v3/files/abc?alt=media'],
  ['dropbox', 'https://api.dropboxapi.com/2/files/get_temporary_link#id%3Abook.epub'],
  ['onedrive', 'https://graph.microsoft.com/v1.0/me/drive/items/abc/content'],
  [
    'opds php',
    'https://cbetaonline.dila.edu.tw/getData.php?type=ebooks_export&export_type=epub&work=C1163',
  ],
  ['opds gutenberg', 'https://www.gutenberg.org/ebooks/2641.epub.images'],
] as const

describe('summaryFileMeta', () => {
  it('keeps the shelf extension for cloud and opds urls', () => {
    for (const [, url] of cloudUrls) {
      const options = createOpenOptions(url, { id: 'simple-1', ...summaryFileMeta(shelf) })
      expect(options.extension).toBe('.epub')
      expect(options.fileName).toBe('Book.epub')
      expect(options.fileSize).toBe(12)
      expect(options.id).toBe('simple-1')
    }
  })

  it('derives the extension from the shelf file name', () => {
    const options = createOpenOptions(
      'https://www.googleapis.com/drive/v3/files/abc?alt=media',
      summaryFileMeta({ fileName: 'Book.EPUB' }),
    )
    expect(options.extension).toBe('.epub')
    expect(options.fileName).toBe('Book.EPUB')
  })

  it('uses the open tab when the shelf record has no suffix', () => {
    const options = createOpenOptions(
      'https://graph.microsoft.com/v1.0/me/drive/items/abc/content',
      summaryFileMeta(
        { fileName: 'Book' },
        { extension: '.epub', fileName: 'Book.epub', fileSize: 20 },
      ),
    )
    expect(options.extension).toBe('.epub')
    expect(options.fileName).toBe('Book')
    expect(options.fileSize).toBe(20)
  })

  it('derives the extension from the tab file name', () => {
    const options = createOpenOptions(
      'https://www.gutenberg.org/ebooks/2641.epub.images',
      summaryFileMeta(undefined, { fileName: 'Story.epub', fileSize: 8 }),
    )
    expect(options.extension).toBe('.epub')
    expect(options.fileName).toBe('Story.epub')
    expect(options.fileSize).toBe(8)
  })
})
