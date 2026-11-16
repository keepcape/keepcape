import { describe, expect, it } from 'vitest'
import {
  bookFileName,
  parseBookUrl,
  supportedUrlExtension,
  urlBookNeedsExtension,
} from '@/bookshelf/import/importBookFromUrl'

const extensions = ['.pdf', '.epub', '.txt']

describe('url book links', () => {
  it('uses a supported suffix from the link and ignores the query', () => {
    const url = 'https://example.com/book.epub?token=1'
    expect(supportedUrlExtension(url, extensions)).toBe('.epub')
    expect(urlBookNeedsExtension(url, extensions)).toBe(false)
    expect(bookFileName(url, '.epub')).toBe('book.epub')
  })

  it('asks for a suffix when the link has none', () => {
    const url = 'https://example.com/download'
    expect(supportedUrlExtension(url, extensions)).toBe('')
    expect(urlBookNeedsExtension(url, extensions)).toBe(true)
    expect(bookFileName(url, '.pdf')).toBe('download.pdf')
  })

  it('asks for a suffix when the link suffix is not a shelf format', () => {
    const url = 'https://example.com/file.zip'
    expect(supportedUrlExtension(url, extensions)).toBe('')
    expect(urlBookNeedsExtension(url, extensions)).toBe(true)
    expect(bookFileName(url, '.epub')).toBe('file.epub')
  })

  it('ignores blank rows and names a bare link book', () => {
    expect(urlBookNeedsExtension('  ', extensions)).toBe(false)
    expect(bookFileName('https://example.com/', '.txt')).toBe('book.txt')
  })

  it('accepts only http and https links', () => {
    expect(parseBookUrl(' https://example.com/a.epub ')).toBe('https://example.com/a.epub')
    expect(parseBookUrl('http://example.com/a.pdf')).toBe('http://example.com/a.pdf')
    expect(parseBookUrl('ftp://example.com/a.epub')).toBeUndefined()
    expect(parseBookUrl('not a url')).toBeUndefined()
  })

  it('lowercases the suffix taken from the link', () => {
    expect(supportedUrlExtension('https://example.com/Book.PDF', extensions)).toBe('.pdf')
    expect(bookFileName('https://example.com/Book.PDF', '.pdf')).toBe('Book.pdf')
  })
})
