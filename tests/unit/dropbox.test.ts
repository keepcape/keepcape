import { describe, expect, it } from 'vitest'
import { isSupportedDropboxName, dropboxShelfHandle } from '@/bookshelf/dropbox/dropbox'
import { DropboxScopeError, isDropboxInsufficientScope, isDropboxUnauthorized } from '@/bookshelf/dropbox/dropboxAuth'
import {
  collapseDropboxCrumbs,
  dropboxApiPath,
  dropboxCachedEntries,
  dropboxHasMore,
  dropboxListFolderBody,
  dropboxNextCursor,
  dropboxSearchBody,
  mapDropboxDirectory,
  readDropboxListPage,
  readDropboxSearchPage,
  storeDropboxFolderPage,
} from '@/bookshelf/dropbox/dropboxBrowse'

const supportedName = (fileName: string) => isSupportedDropboxName(fileName, ['.epub', '.pdf'])

describe('dropbox browse', () => {
  it('normalizes a file id for the temporary link api', () => {
    expect(dropboxApiPath('abc')).toBe('id:abc')
    expect(dropboxApiPath('id:abc')).toBe('id:abc')
    expect(dropboxApiPath('/Books/story.epub')).toBe('/Books/story.epub')
    expect(dropboxApiPath('  ')).toBe('')
    expect(dropboxShelfHandle('id:book')).toBe(
      'https://api.dropboxapi.com/2/files/get_temporary_link#id%3Abook',
    )
  })

  it('lists the Dropbox root with an empty path', () => {
    expect(dropboxListFolderBody('')).toMatchObject({
      path: '',
      recursive: false,
      include_mounted_folders: true,
      limit: 50,
    })
    expect(dropboxListFolderBody('id:folder')).toMatchObject({ path: 'id:folder' })
    expect(dropboxListFolderBody('folder')).toMatchObject({ path: 'id:folder' })
  })

  it('keeps folders and supported books from a directory page', () => {
    expect(
      mapDropboxDirectory(
        [
          {
            '.tag': 'file',
            id: 'id:book',
            name: 'Story.EPUB',
            size: 12,
            client_modified: '2024-01-02T03:04:05Z',
          },
          { '.tag': 'file', id: 'id:notes', name: 'notes.zip', size: 4 },
          { '.tag': 'folder', id: 'id:dir', name: 'Novels' },
          { '.tag': 'deleted', id: 'id:gone', name: 'old.epub' },
          { '.tag': 'file', name: 'missing-id.pdf', size: 1 },
        ],
        supportedName,
      ),
    ).toEqual([
      { id: 'id:dir', name: 'Novels', isFolder: true, size: 0, modifiedAt: '' },
      {
        id: 'id:book',
        name: 'Story.EPUB',
        isFolder: false,
        size: 12,
        modifiedAt: '2024-01-02T03:04:05Z',
      },
    ])
  })

  it('searches the whole Dropbox and keeps a cursor while more matches remain', () => {
    expect(dropboxSearchBody('story')).toEqual({
      query: 'story',
      options: {
        path: '',
        filename_only: true,
        max_results: 100,
      },
    })
    const page = readDropboxSearchPage(
      {
        matches: [
          {
            metadata: {
              '.tag': 'metadata',
              metadata: {
                '.tag': 'file',
                id: 'id:book',
                name: 'Story.epub',
                size: 12,
                path_display: '/Books/Novels/Story.epub',
              },
            },
          },
          {
            metadata: {
              '.tag': 'metadata',
              metadata: {
                '.tag': 'file',
                id: 'id:zip',
                name: 'notes.zip',
                size: 1,
                path_display: '/notes.zip',
              },
            },
          },
          {
            metadata: {
              '.tag': 'metadata',
              metadata: {
                '.tag': 'folder',
                id: 'id:dir',
                name: 'Novels',
                path_display: '/Books/Novels',
              },
            },
          },
        ],
        has_more: true,
        cursor: 'cursor-1',
      },
      supportedName,
    )
    expect(page.cursor).toBe('cursor-1')
    expect(page.entries).toEqual([
      { id: 'id:dir', name: 'Novels', isFolder: true, size: 0, modifiedAt: '', location: 'Books' },
      {
        id: 'id:book',
        name: 'Story.epub',
        isFolder: false,
        size: 12,
        modifiedAt: '',
        location: 'Books/Novels',
      },
    ])
    expect(
      readDropboxSearchPage({ matches: [], has_more: false, cursor: 'cursor-2' }, supportedName).cursor,
    ).toBeUndefined()
  })

  it('keeps the cursor only while another page remains', () => {
    const page = readDropboxListPage(
      {
        entries: [{ '.tag': 'file', id: 'id:book', name: 'Story.epub', size: 12 }],
        cursor: 'cursor-1',
        has_more: true,
      },
      supportedName,
    )
    expect(page.cursor).toBe('cursor-1')
    expect(page.entries.map((entry) => entry.id)).toEqual(['id:book'])
    expect(
      readDropboxListPage(
        {
          entries: [],
          cursor: 'cursor-2',
          has_more: false,
        },
        supportedName,
      ).cursor,
    ).toBeUndefined()
  })

  it('collapses a long folder path and keeps loaded folder pages', () => {
    expect(
      collapseDropboxCrumbs([
        { id: '', name: 'Dropbox' },
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
      ]).map((item) => (item.kind === 'crumb' ? item.name : '…')),
    ).toEqual(['Dropbox', 'A', 'B'])

    const collapsed = collapseDropboxCrumbs([
      { id: '', name: 'Dropbox' },
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
      { id: 'c', name: 'C' },
      { id: 'd', name: 'D' },
    ])
    expect(collapsed.map((item) => (item.kind === 'crumb' ? item.name : '…'))).toEqual([
      'Dropbox',
      '…',
      'C',
      'D',
    ])
    expect(collapsed[1]).toMatchObject({ kind: 'ellipsis', indexes: [1, 2] })

    const first = storeDropboxFolderPage(undefined, {
      entries: [{ id: 'id:book', name: 'Story.epub', isFolder: false, size: 12, modifiedAt: '' }],
      cursor: 'cursor-1',
    })
    expect(dropboxHasMore(first)).toBe(true)
    expect(dropboxNextCursor(first)).toBe('cursor-1')
    expect(dropboxNextCursor(undefined)).toBeUndefined()
    const second = storeDropboxFolderPage(first, {
      entries: [{ id: 'id:more', name: 'More.epub', isFolder: false, size: 8, modifiedAt: '' }],
    })
    expect(dropboxHasMore(second)).toBe(false)
    expect(dropboxCachedEntries(second).map((entry) => entry.id)).toEqual(['id:book', 'id:more'])
  })

  it('recognizes an expired token and a missing list scope', () => {
    expect(isDropboxUnauthorized(new Error('Unauthorized! status: 401'))).toBe(true)
    expect(isDropboxUnauthorized(new DropboxScopeError())).toBe(false)
    expect(isDropboxUnauthorized(new Error('File not found! status: 404'))).toBe(false)
    expect(
      isDropboxInsufficientScope({
        error_summary: 'insufficient_scope/',
        error: { '.tag': 'insufficient_scope' },
      }),
    ).toBe(true)
    expect(isDropboxInsufficientScope({ error_summary: 'path/not_found/' })).toBe(false)
  })
})
