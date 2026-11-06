import { describe, expect, it } from 'vitest'
import {
  formatResourceExtension,
  formatResourceSize,
  joinMetaParts,
  metadataFromResource,
  pickResourceText,
  resourceSourceLabel,
} from '@/bookshelf/resourceListMeta'
import type { Resource } from '@/bookshelf/types'

const t = (key: string, fallback: string) => fallback

describe('pickResourceText', () => {
  it('prefers manual fields and falls back to AI metadata', () => {
    const resource: Resource = {
      publisher: '  人民文学  ',
      aiMetadata: {
        publisher: 'AI出版社',
        issueDate: '2020-01',
        abstract: 'AI摘要',
      },
    }
    expect(pickResourceText(resource, 'publisher')).toBe('人民文学')
    expect(pickResourceText(resource, 'issueDate')).toBe('2020-01')
    expect(pickResourceText(resource, 'abstract')).toBe('AI摘要')
  })

  it('stringifies a Date issueDate instead of calling trim', () => {
    const issueDate = new Date('2020-01-01T00:00:00.000Z')
    expect(
      pickResourceText(
        { issueDate: issueDate as unknown as string },
        'issueDate',
      ),
    ).toBe('2020-01-01T00:00:00.000Z')
    expect(
      pickResourceText(
        {
          aiMetadata: { issueDate: issueDate as unknown as string },
        },
        'issueDate',
      ),
    ).toBe('2020-01-01T00:00:00.000Z')
  })
})

describe('metadataFromResource', () => {
  it('prefers manual fields and falls back to AI metadata', () => {
    expect(
      metadataFromResource({
        title: '  用户书名  ',
        fileName: 'book.epub',
        extension: '.epub',
        size: 2048,
        author: '手动作者',
        aiMetadata: {
          title: 'AI书名',
          author: 'AI作者',
          publisher: 'AI出版社',
          issueDate: '2020-01',
        },
      }),
    ).toEqual({
      title: '用户书名',
      author: '手动作者',
      publisher: 'AI出版社',
      issueDate: '2020-01',
      fileName: 'book.epub',
      extension: '.epub',
      size: 2048,
    })
  })

  it('returns undefined when the resource has no overlay fields', () => {
    expect(metadataFromResource({})).toBeUndefined()
  })
})

describe('formatResourceExtension', () => {
  it('normalizes stored and filename extensions', () => {
    expect(formatResourceExtension({ extension: '.epub' })).toBe('EPUB')
    expect(formatResourceExtension({ fileName: 'book.PDF' })).toBe('PDF')
    expect(formatResourceExtension({})).toBe('')
  })
})

describe('formatResourceSize', () => {
  it('formats valid sizes and skips invalid ones', () => {
    expect(formatResourceSize(1024)).toBe('1 KB')
    expect(formatResourceSize(2048)).toBe('2.00 KB')
    expect(formatResourceSize(0)).toBe('0 B')
    expect(formatResourceSize(undefined)).toBe('')
    expect(formatResourceSize(-1)).toBe('')
  })
})

describe('resourceSourceLabel', () => {
  it('maps known sources and skips missing ones', () => {
    expect(resourceSourceLabel('local', t)).toBe('Local')
    expect(resourceSourceLabel('googledrive', t)).toBe('Google Drive')
    expect(resourceSourceLabel(undefined, t)).toBe('')
  })
})

describe('joinMetaParts', () => {
  it('joins non-empty parts with a middot', () => {
    expect(joinMetaParts(['EPUB', '', '1 KB', 'Local'])).toBe('EPUB · 1 KB · Local')
    expect(joinMetaParts(['  ', undefined])).toBe('')
  })
})
