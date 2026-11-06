import { describe, expect, it } from 'vitest'
import {
  bibliographicFromMetadata,
  formatAuthors,
  needsMetadataExtract,
  usableBookTitle,
} from '@/bookshelf/bibliographicMetadata'

describe('formatAuthors', () => {
  it('joins authors with a Chinese pause mark', () => {
    expect(formatAuthors(['Jane Doe', '  John  '])).toBe('Jane Doe、John')
  })

  it('returns an empty string when there are no authors', () => {
    expect(formatAuthors()).toBe('')
    expect(formatAuthors([])).toBe('')
    expect(formatAuthors(['  '])).toBe('')
  })
})

describe('bibliographicFromMetadata', () => {
  it('maps title, author, publisher and issue date', () => {
    expect(
      bibliographicFromMetadata({
        title: '  Book  ',
        author: ['Alice', 'Bob'],
        publisher: ' Press ',
        issueDate: '2020-01-01',
      }),
    ).toEqual({
      title: 'Book',
      author: 'Alice、Bob',
      publisher: 'Press',
      issueDate: '2020-01-01',
    })
  })

  it('always writes author so extraction does not retry', () => {
    expect(bibliographicFromMetadata(null)).toEqual({ author: '' })
    expect(bibliographicFromMetadata({ title: '' })).toEqual({ author: '' })
  })

  it('does not write a SAF document id as the title', () => {
    expect(
      bibliographicFromMetadata({
        title: 'primary%3A%2Fstorage%2Femulated%2F0%2FDocuments%2F%E5%A4%B8%E5%85%8B.pdf',
      }),
    ).toEqual({ author: '' })
  })
})

describe('usableBookTitle', () => {
  it('returns empty for encoded SAF document ids', () => {
    expect(
      usableBookTitle('primary%3A%2Fstorage%2Femulated%2F0%2FDocuments%2F%E5%A4%B8%E5%85%8B.pdf'),
    ).toBe('')
  })

  it('keeps a real book title', () => {
    expect(usableBookTitle('  夸克网盘使用指南  ')).toBe('夸克网盘使用指南')
  })
})

describe('needsMetadataExtract', () => {
  it('treats a missing author as not yet extracted', () => {
    expect(needsMetadataExtract({})).toBe(true)
    expect(needsMetadataExtract({ author: '' })).toBe(false)
    expect(needsMetadataExtract({ author: 'Alice' })).toBe(false)
  })
})
