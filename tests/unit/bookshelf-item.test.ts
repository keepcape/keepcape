import { describe, expect, it } from 'vitest'
import { BOOKSHELF_ABSTRACT_MAX_CHARS, toBookshelfItem } from '@/bookshelf/bookshelfItem'

describe('toBookshelfItem', () => {
  it('flattens bibliographic fields and prefers manual values over AI metadata', () => {
    const item = toBookshelfItem({
      id: 3,
      simpleId: 'abc',
      fileName: 'book.epub',
      title: '  Manual Title  ',
      publisher: '  人民文学  ',
      handle: 'opfs://book.epub',
      aiMetadata: {
        title: 'AI Title',
        author: 'AI Author',
        publisher: 'AI出版社',
        issueDate: '2020-01',
        abstract: 'AI摘要',
        recommendedBooks: [{ title: 'x', author: 'y', introduction: 'z' }],
      },
    })
    expect(item).toEqual({
      id: 3,
      simpleId: 'abc',
      fileName: 'book.epub',
      title: 'Manual Title',
      author: 'AI Author',
      publisher: '人民文学',
      issueDate: '2020-01',
      abstract: 'AI摘要',
    })
    expect(item).not.toHaveProperty('handle')
    expect(item).not.toHaveProperty('aiMetadata')
  })

  it('keeps an empty author so metadata extract does not run again', () => {
    const item = toBookshelfItem({
      simpleId: 'done',
      coverStatus: 'done',
      author: '',
    })
    expect(item.author).toBe('')
  })

  it('truncates a long abstract for the list row', () => {
    const abstract = '摘'.repeat(BOOKSHELF_ABSTRACT_MAX_CHARS + 40)
    const item = toBookshelfItem({ abstract })
    expect(item.abstract).toHaveLength(BOOKSHELF_ABSTRACT_MAX_CHARS)
    expect(item.abstract).toBe('摘'.repeat(BOOKSHELF_ABSTRACT_MAX_CHARS))
  })

  it('leaves allowSync off the list row until resource-settings is applied', () => {
    expect(toBookshelfItem({ allowSync: false })).not.toHaveProperty('allowSync')
    expect(toBookshelfItem({ allowSync: true })).not.toHaveProperty('allowSync')
    expect(toBookshelfItem({})).not.toHaveProperty('allowSync')
  })

  it('maps a remoteResourceId onto the list row', () => {
    expect(toBookshelfItem({ remoteResourceId: 'oss-9' }).remoteResourceId).toBe('oss-9')
    expect(toBookshelfItem({ remoteResourceId: '  ' })).not.toHaveProperty('remoteResourceId')
    expect(toBookshelfItem({})).not.toHaveProperty('remoteResourceId')
  })

  it('treats a resource that already finished metadata sync as synced', () => {
    expect(toBookshelfItem({ serverTime: '2026-02-01T00:00:00.000Z' }).fileSynced).toBe(true)
    expect(toBookshelfItem({ fileSynced: true }).fileSynced).toBe(true)
    expect(
      toBookshelfItem({ serverTime: '2026-02-01T00:00:00.000Z', fileSynced: false }).fileSynced,
    ).toBe(false)
    expect(toBookshelfItem({ remoteResourceId: 'oss-9' }).fileSynced).toBeUndefined()
    expect(toBookshelfItem({ customFileId: 'drive-1', from: 'googledrive' }).fileSynced).toBeUndefined()
  })

  it('maps a remoteCover onto the list row', () => {
    expect(toBookshelfItem({ remoteCover: 'https://cdn.example/cover.jpg' }).remoteCover).toBe(
      'https://cdn.example/cover.jpg',
    )
    expect(toBookshelfItem({ remoteCover: '  ' })).not.toHaveProperty('remoteCover')
    expect(toBookshelfItem({})).not.toHaveProperty('remoteCover')
  })
})
