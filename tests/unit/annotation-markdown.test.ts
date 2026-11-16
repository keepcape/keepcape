import { describe, expect, it } from 'vitest'
import {
  buildAnnotationFileName,
  buildAnnotationMarkdown,
  buildAnnotationPlainText,
  formatAbsoluteLocalDateTime,
  formatAnnotationLocation,
  type AnnotationExportItem,
  type MarkdownNavNode,
} from '@/export/annotationMarkdown'

const options = {
  includeIcon: false,
  includeTime: true,
  includeLocation: true,
}

const item = (patch: Partial<AnnotationExportItem> & Pick<AnnotationExportItem, 'id'>): AnnotationExportItem => ({
  kind: 'highlight',
  text: patch.id,
  ...patch,
})

const nav = (): MarkdownNavNode[] => [
  {
    title: 'Book',
    url: 'book',
    children: [
      {
        title: 'Chapter 1',
        url: 'ch-1',
        children: [
          { title: 'Section', url: 'ch-1-section', children: [] },
        ],
      },
      { title: 'Chapter 2', url: 'ch-2', children: [] },
    ],
  },
]

describe('annotation markdown', () => {
  it('formats an absolute local date and time', () => {
    const stamp = new Date(2026, 10, 16, 17, 5, 30).getTime()
    expect(formatAbsoluteLocalDateTime(stamp)).toBe('2026-11-16 17:05')
    expect(formatAbsoluteLocalDateTime(Number.NaN)).toBe('')
  })

  it('formats page and progress together', () => {
    expect(formatAnnotationLocation({ pageNumber: 3, progress: 0.125 }, (page) => `Page ${page}`))
      .toBe('Page 3 · 12.50%')
  })

  it('hangs items on the toc by navUrl and keeps chapter order', () => {
    const markdown = buildAnnotationMarkdown(
      [
        item({ id: 'late', text: 'Later', navUrl: 'ch-2', progress: 0.8 }),
        item({ id: 'early', text: 'Earlier', navUrl: 'ch-1', progress: 0.2, notes: ['A note'] }),
        item({
          id: 'nested',
          text: 'Nested',
          navUrl: 'ch-1-section',
          progress: 0.4,
          sections: [{ title: 'Brief', body: 'Short' }],
        }),
      ],
      nav(),
      { ...options, includeTime: false, includeLocation: false },
    )
    const chapter1 = markdown.indexOf('## Chapter 1')
    const nested = markdown.indexOf('### Section')
    const chapter2 = markdown.indexOf('## Chapter 2')
    expect(chapter1).toBeGreaterThanOrEqual(0)
    expect(nested).toBeGreaterThan(chapter1)
    expect(chapter2).toBeGreaterThan(nested)
    expect(markdown.indexOf('Earlier')).toBeLessThan(nested)
    expect(markdown).toContain('A note')
    expect(markdown).toContain('**Brief**')
    expect(markdown).toContain('Short')
    expect(markdown).not.toContain('## Book')
    expect(markdown).not.toContain('## Other')
  })

  it('matches old records by title and leaves the rest under Other', () => {
    const markdown = buildAnnotationMarkdown(
      [
        item({ id: 'titled', text: 'By title', navTitle: 'Chapter 2' }),
        item({ id: 'lost', text: 'Nowhere', navUrl: 'missing', navTitle: 'Chapter 2' }),
        item({ id: 'blank', text: 'Loose' }),
      ],
      nav(),
      { ...options, includeTime: false, includeLocation: false },
      { other: 'Other', page: (page) => `Page ${page}` },
    )
    const chapter2 = markdown.indexOf('## Chapter 2')
    const other = markdown.indexOf('## Other')
    expect(chapter2).toBeGreaterThanOrEqual(0)
    expect(markdown.indexOf('By title')).toBeGreaterThan(chapter2)
    expect(markdown.indexOf('By title')).toBeLessThan(other)
    expect(markdown.indexOf('Nowhere')).toBeGreaterThan(other)
    expect(markdown.indexOf('Loose')).toBeGreaterThan(other)
  })

  it('appends location and the absolute updated time when those switches are on', () => {
    const markdown = buildAnnotationMarkdown(
      [
        item({
          id: 'marked',
          text: 'Quoted',
          navUrl: 'ch-1',
          pageNumber: 4,
          progress: 0.5,
          updatedAt: new Date(2026, 10, 16, 17, 5).getTime(),
          imageDataUrl: 'data:image/jpeg;base64,aaa',
        }),
      ],
      nav(),
      options,
    )
    expect(markdown).toContain('![](data:image/jpeg;base64,aaa)')
    expect(markdown).toContain('Quoted')
    expect(markdown).toContain('Page 4 · 50.00%')
    expect(markdown).toContain('2026-11-16 17:05')
    expect(markdown).not.toContain('<img')
  })

  it('prefixes a type icon when requested', () => {
    const markdown = buildAnnotationMarkdown(
      [
        item({
          id: 'icon',
          text: 'Word',
          navUrl: 'ch-1',
          icon: { name: 'lookup', color: '#0ea5e9' },
        }),
      ],
      nav(),
      { includeIcon: true, includeTime: false, includeLocation: false },
    )
    expect(markdown).toContain('<img src="data:image/svg+xml;base64,')
    expect(markdown).toContain('Word')
  })

  it('copies the same order as plain text without markdown marks, icons, or images', () => {
    const plain = buildAnnotationPlainText(
      [
        item({
          id: 'early',
          text: 'Earlier',
          navUrl: 'ch-1',
          progress: 0.2,
          notes: ['A note'],
          pageNumber: 2,
          updatedAt: new Date(2026, 10, 16, 17, 5).getTime(),
          imageDataUrl: 'data:image/jpeg;base64,aaa',
          icon: { name: 'highlighter', color: '#E9D48A' },
        }),
        item({
          id: 'nested',
          text: 'Nested',
          navUrl: 'ch-1-section',
          progress: 0.4,
          sections: [{ title: 'Brief', body: 'Short' }],
        }),
      ],
      nav(),
      options,
    )
    expect(plain.indexOf('Chapter 1')).toBeLessThan(plain.indexOf('Earlier'))
    expect(plain.indexOf('Earlier')).toBeLessThan(plain.indexOf('Section'))
    expect(plain.indexOf('Section')).toBeLessThan(plain.indexOf('Nested'))
    expect(plain).toContain('A note')
    expect(plain).toContain('Brief')
    expect(plain).toContain('Short')
    expect(plain).toContain('Page 2 · 20.00%')
    expect(plain).toContain('2026-11-16 17:05')
    expect(plain).not.toContain('**')
    expect(plain).not.toContain('#')
    expect(plain).not.toContain('![](')
    expect(plain).not.toContain('<img')
  })

  it('builds a dated file name from the book title and kind', () => {
    expect(buildAnnotationFileName('My Book', 'explain', new Date(2026, 10, 16, 8, 0)))
      .toBe('My Book-explains-2026-11-16.md')
  })
})
