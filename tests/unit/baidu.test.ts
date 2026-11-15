import { describe, expect, it } from 'vitest'
import { baiduShelfHandle, isSupportedBaiduName } from '@/bookshelf/baidu/baidu'
import { BaiduApiError, BaiduAuthError, isBaiduUnauthorized } from '@/bookshelf/baidu/baiduAuth'
import {
  BAIDU_PAGE_SIZE,
  baiduCachedEntries,
  baiduDir,
  baiduDownloadUrl,
  baiduFileMetasUrl,
  baiduFsidsParam,
  baiduHasMore,
  baiduListQuery,
  baiduNextStart,
  baiduSearchQuery,
  collapseBaiduCrumbs,
  mapBaiduDirectory,
  parseBaiduJson,
  readBaiduDlink,
  readBaiduListPage,
  readBaiduSearchPage,
  storeBaiduFolderPage,
} from '@/bookshelf/baidu/baiduBrowse'
import { BAIDU_SEARCH_PAGE_SIZE } from '@/bookshelf/import/cloudSearchLimit'

const supportedName = (fileName: string) => isSupportedBaiduName(fileName, ['.epub', '.pdf'])

const book = (index: number, extension = 'epub') => ({
  isdir: 0,
  path: `/books/story-${index}.${extension}`,
  server_filename: `story-${index}.${extension}`,
  fs_id: index + 1,
  size: 12,
  server_mtime: 1596078019,
})

describe('baidu browse', () => {
  it('lists the drive root with start and limit', () => {
    expect(baiduDir('')).toBe('/')
    expect(baiduDir('books')).toBe('/books')
    expect(baiduListQuery('/', 0)).toEqual({
      method: 'list',
      dir: '/',
      start: 0,
      limit: BAIDU_PAGE_SIZE,
      order: 'name',
      desc: 0,
      folder: 0,
      web: 0,
    })
    expect(baiduListQuery('/apps/reader', 100).dir).toBe('/apps/reader')
    expect(baiduShelfHandle('42')).toBe('https://pan.baidu.com/rest/2.0/xpan/multimedia#42')
  })

  it('keeps folders and supported books from a directory page', () => {
    expect(
      mapBaiduDirectory(
        [
          book(1),
          {
            isdir: 0,
            path: '/notes.zip',
            server_filename: 'notes.zip',
            fs_id: 9,
            size: 4,
          },
          {
            isdir: 1,
            path: '/Novels',
            server_filename: 'Novels',
            fs_id: 3,
          },
          { isdir: 0, server_filename: 'missing-path.pdf', fs_id: 4, size: 1 },
          { isdir: 0, path: '/books/no-id.epub', server_filename: 'no-id.epub', size: 1 },
        ],
        supportedName,
      ),
    ).toEqual([
      { id: '/Novels', fsId: '3', name: 'Novels', isFolder: true, size: 0, modifiedAt: '' },
      {
        id: '/books/story-1.epub',
        fsId: '2',
        name: 'story-1.epub',
        isFolder: false,
        size: 12,
        modifiedAt: new Date(1596078019 * 1000).toISOString(),
      },
    ])
  })

  it('reads a folder from a parsed native JSON object', () => {
    const page = readBaiduListPage(
      {
        errno: 0,
        list: [
          {
            isdir: 1,
            path: '/PDF',
            server_filename: 'PDF',
            fs_id: 339382498881832,
            size: 0,
            server_mtime: 1777604227,
          },
          {
            isdir: 0,
            path: '/notes.zip',
            server_filename: 'notes.zip',
            fs_id: 9,
            size: 4,
          },
        ],
      },
      supportedName,
      0,
    )
    expect(page.entries).toEqual([
      {
        id: '/PDF',
        fsId: '339382498881832',
        name: 'PDF',
        isFolder: true,
        size: 0,
        modifiedAt: new Date(1777604227 * 1000).toISOString(),
      },
    ])
    expect(page.nextStart).toBeUndefined()
  })

  it('advances start by the raw page length, including files that were filtered out', () => {
    const full = Array.from({ length: BAIDU_PAGE_SIZE }, (_, index) => book(index, 'zip'))
    const page = readBaiduListPage({ errno: 0, list: full }, supportedName, 0)
    expect(page.entries).toEqual([])
    expect(page.nextStart).toBe(BAIDU_PAGE_SIZE)
    expect(
      readBaiduListPage({ errno: 0, list: [book(1)] }, supportedName, BAIDU_PAGE_SIZE).nextStart,
    ).toBeUndefined()
  })

  it('rejects a non-zero errno', () => {
    expect(() => readBaiduListPage({ errno: -9, list: [] }, supportedName, 0)).toThrow(BaiduApiError)
    try {
      readBaiduListPage({ errno: -7 }, supportedName, 0)
    } catch (error) {
      expect(error).toBeInstanceOf(BaiduApiError)
      expect((error as BaiduApiError).errno).toBe(-7)
    }
  })

  it('searches the whole drive and keeps the next page while the page is full', () => {
    expect(baiduSearchQuery('story', 1)).toEqual({
      method: 'search',
      key: 'story',
      dir: '/',
      recursion: 1,
      page: 1,
      num: BAIDU_SEARCH_PAGE_SIZE,
      web: 0,
    })
    const matches = Array.from({ length: BAIDU_SEARCH_PAGE_SIZE }, (_, index) =>
      index === 0
        ? {
            isdir: 0,
            path: '/Books/Novels/Story.epub',
            server_filename: 'Story.epub',
            fs_id: 8,
            size: 12,
          }
        : book(index, 'zip'),
    )
    const page = readBaiduSearchPage({ errno: 0, list: matches }, supportedName, 1)
    expect(page.nextStart).toBe(2)
    expect(page.entries).toEqual([
      {
        id: '/Books/Novels/Story.epub',
        fsId: '8',
        name: 'Story.epub',
        isFolder: false,
        size: 12,
        modifiedAt: '',
        location: 'Books/Novels',
      },
    ])
    expect(readBaiduSearchPage({ errno: 0, list: [] }, supportedName, 2).nextStart).toBeUndefined()
  })

  it('keeps a large fs_id as a string and builds the download link', () => {
    const fsId = '1234567890123456789'
    const parsed = parseBaiduJson(`{"errno":0,"list":[{"fs_id":${fsId},"dlink":"https://d.pcs.baidu.com/file/book"}]}`)
    expect(readBaiduDlink(parsed)).toBe('https://d.pcs.baidu.com/file/book')
    expect(baiduFsidsParam(fsId)).toBe(`[${fsId}]`)
    expect(baiduFileMetasUrl('token', fsId)).toContain(`fsids=${encodeURIComponent(`[${fsId}]`)}`)
    expect(baiduDownloadUrl('https://d.pcs.baidu.com/file/book?fid=1', 'token')).toBe(
      'https://d.pcs.baidu.com/file/book?fid=1&access_token=token',
    )
    expect(baiduFsidsParam('abc')).toBe('')
  })

  it('collapses a long folder path and keeps loaded folder pages', () => {
    expect(
      collapseBaiduCrumbs([
        { id: '/', name: 'Baidu Netdisk' },
        { id: '/A', name: 'A' },
        { id: '/A/B', name: 'B' },
      ]).map((item) => (item.kind === 'crumb' ? item.name : '…')),
    ).toEqual(['Baidu Netdisk', 'A', 'B'])

    const collapsed = collapseBaiduCrumbs([
      { id: '/', name: 'Baidu Netdisk' },
      { id: '/A', name: 'A' },
      { id: '/A/B', name: 'B' },
      { id: '/A/B/C', name: 'C' },
      { id: '/A/B/C/D', name: 'D' },
    ])
    expect(collapsed.map((item) => (item.kind === 'crumb' ? item.name : '…'))).toEqual([
      'Baidu Netdisk',
      '…',
      'C',
      'D',
    ])
    expect(collapsed[1]).toMatchObject({ kind: 'ellipsis', indexes: [1, 2] })

    const first = storeBaiduFolderPage(undefined, {
      entries: [
        {
          id: '/books/story.epub',
          fsId: '1',
          name: 'story.epub',
          isFolder: false,
          size: 12,
          modifiedAt: '',
        },
      ],
      nextStart: BAIDU_PAGE_SIZE,
    })
    expect(baiduHasMore(first)).toBe(true)
    expect(baiduNextStart(first)).toBe(BAIDU_PAGE_SIZE)
    expect(baiduNextStart(undefined)).toBeUndefined()
    const second = storeBaiduFolderPage(first, {
      entries: [
        {
          id: '/books/more.epub',
          fsId: '2',
          name: 'more.epub',
          isFolder: false,
          size: 8,
          modifiedAt: '',
        },
      ],
    })
    expect(baiduHasMore(second)).toBe(false)
    expect(baiduCachedEntries(second).map((entry) => entry.id)).toEqual([
      '/books/story.epub',
      '/books/more.epub',
    ])
  })

  it('recognizes an expired token and leaves other errors alone', () => {
    expect(isBaiduUnauthorized(new BaiduApiError(-6))).toBe(true)
    expect(isBaiduUnauthorized(new BaiduApiError(111))).toBe(true)
    expect(isBaiduUnauthorized(new BaiduApiError(-9))).toBe(false)
    expect(isBaiduUnauthorized(new BaiduAuthError())).toBe(false)
    expect(isBaiduUnauthorized(new Error('Unauthorized! status: 401'))).toBe(true)
    expect(isBaiduUnauthorized(new Error('HTTP error! status: 500'))).toBe(false)
  })
})
