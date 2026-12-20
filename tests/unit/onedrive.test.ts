import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { describe, expect, it } from 'vitest'
import { cloudSearchCanRequest } from '@/bookshelf/import/cloudSearchLimit'
import { oneDriveAccount } from '@/bookshelf/onedrive/catalog'
import { createOneDriveNetdisk, isSupportedOneDriveName, oneDriveContentUrl } from '@/bookshelf/onedrive/oneDrive'
import { isOneDriveUnauthorized, oneDriveRequestOptions } from '@/bookshelf/onedrive/oneDriveAuth'
import {
  collapseOneDriveCrumbs,
  mapOneDriveDirectory,
  oneDriveCachedEntries,
  oneDriveChildrenUrl,
  oneDriveHasMore,
  oneDriveNextPageUrl,
  matchesOneDriveSearchQuery,
  oneDriveSearchUrl,
  storeOneDriveFolderPage,
} from '@/bookshelf/onedrive/oneDriveBrowse'

const supportedName = (fileName: string) => isSupportedOneDriveName(fileName, ['.epub', '.pdf'])

describe('onedrive import', () => {
  it('builds a content url without putting the raw id in the path', () => {
    expect(oneDriveContentUrl('abc/123')).toBe(
      'https://graph.microsoft.com/v1.0/me/drive/items/abc%2F123/content',
    )
  })

  it('keeps folders and supported books from a directory page', () => {
    expect(oneDriveChildrenUrl('')).toContain('/me/drive/root/children')
    expect(oneDriveChildrenUrl('')).toContain('$top=50')
    expect(oneDriveChildrenUrl('abc/123')).toContain('/me/drive/items/abc%2F123/children')
    expect(
      mapOneDriveDirectory(
        [
          {
            id: 'file',
            name: 'Story.EPUB',
            size: 12,
            file: {},
            lastModifiedDateTime: '2024-01-02T03:04:05Z',
          },
          { id: 'skip', name: 'notes.zip', size: 4, file: {} },
          { id: 'dir', name: 'Novels', folder: { childCount: 2 } },
        ],
        supportedName,
      ),
    ).toEqual([
      { id: 'dir', name: 'Novels', isFolder: true, size: 0, modifiedAt: '' },
      {
        id: 'file',
        name: 'Story.EPUB',
        isFolder: false,
        size: 12,
        modifiedAt: '2024-01-02T03:04:05Z',
      },
    ])
  })

  it('searches the whole drive and keeps the parent folder', () => {
    expect(oneDriveSearchUrl("o'brien")).toContain("search(q='o''brien')")
    expect(oneDriveSearchUrl('a b')).toContain("search(q='a%20b')")
    expect(oneDriveSearchUrl('story')).toContain('$top=500')
    expect(oneDriveSearchUrl('story')).toContain('parentReference')
    expect(
      mapOneDriveDirectory(
        [
          {
            id: 'file',
            name: 'Story.epub',
            size: 4,
            file: {},
            parentReference: { path: '/drive/root:/Books/Novels' },
          },
          {
            id: 'root-file',
            name: 'Root.pdf',
            size: 2,
            file: {},
            parentReference: { path: '/drive/root:' },
          },
        ],
        supportedName,
      ),
    ).toEqual([
      { id: 'root-file', name: 'Root.pdf', isFolder: false, size: 2, modifiedAt: '' },
      {
        id: 'file',
        name: 'Story.epub',
        isFolder: false,
        size: 4,
        modifiedAt: '',
        location: 'Books/Novels',
      },
    ])
  })

  it('keeps search order and drops names that miss the keyword', () => {
    const mapped = mapOneDriveDirectory(
      [
        {
          id: 'notes',
          name: 'Notes.pdf',
          size: 4,
          file: {},
          parentReference: { path: '/drive/root:/Other' },
        },
        { id: 'dir', name: 'Story', folder: {}, parentReference: { path: '/drive/root:/Books' } },
        {
          id: 'guide',
          name: 'Guide.epub',
          size: 8,
          file: {},
          parentReference: { path: '/drive/root:/Story' },
        },
      ],
      supportedName,
      true,
    )
    expect(mapped.map((entry) => entry.id)).toEqual(['notes', 'dir', 'guide'])
    expect(mapped.filter((entry) => matchesOneDriveSearchQuery(entry, 'story')).map((entry) => entry.id)).toEqual([
      'dir',
      'guide',
    ])
    expect(cloudSearchCanRequest(0, false, 2)).toBe(true)
    expect(cloudSearchCanRequest(1, true, 2)).toBe(true)
    expect(cloudSearchCanRequest(2, true, 2)).toBe(false)
    expect(cloudSearchCanRequest(9, true, 10)).toBe(true)
    expect(cloudSearchCanRequest(10, true, 10)).toBe(false)
    expect(cloudSearchCanRequest(3, false, 10)).toBe(false)
  })

  it('collapses a long folder path and keeps loaded folder pages', () => {
    expect(collapseOneDriveCrumbs([
      { id: '', name: 'OneDrive' },
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
    ]).map((item) => item.kind === 'crumb' ? item.name : '…')).toEqual(['OneDrive', 'A', 'B'])

    const collapsed = collapseOneDriveCrumbs([
      { id: '', name: 'OneDrive' },
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
      { id: 'c', name: 'C' },
      { id: 'd', name: 'D' },
    ])
    expect(collapsed.map((item) => (item.kind === 'crumb' ? item.name : '…'))).toEqual([
      'OneDrive',
      '…',
      'C',
      'D',
    ])
    expect(collapsed[1]).toMatchObject({ kind: 'ellipsis', indexes: [1, 2] })

    const first = storeOneDriveFolderPage(undefined, {
      entries: [{ id: 'book', name: 'Story.epub', isFolder: false, size: 12, modifiedAt: '' }],
      nextLink: 'https://graph.example/next',
    })
    expect(oneDriveHasMore(first)).toBe(true)
    expect(oneDriveNextPageUrl('folder', first)).toBe('https://graph.example/next')
    const second = storeOneDriveFolderPage(first, {
      entries: [{ id: 'more', name: 'More.epub', isFolder: false, size: 8, modifiedAt: '' }],
    })
    expect(oneDriveHasMore(second)).toBe(false)
    expect(oneDriveCachedEntries(second).map((entry) => entry.id)).toEqual(['book', 'more'])
    expect(oneDriveNextPageUrl('', undefined)).toContain('/me/drive/root/children')
  })

  it('attaches the bearer token and recognizes an expired token', () => {
    const options = oneDriveRequestOptions(new FileUrlParserOptions(), 'token-1')
    expect(options.authorizationKey).toBe('Authorization')
    expect(options.authorizationValue).toBe('Bearer token-1')
    expect(isOneDriveUnauthorized(new Error('Unauthorized! status: 401'))).toBe(true)
    expect(isOneDriveUnauthorized(new Error('File not found! status: 404'))).toBe(false)
  })

  it('leaves work or school accounts unimplemented', async () => {
    expect(oneDriveAccount('work').supported).toBe(false)
    const oneDrive = createOneDriveNetdisk({
      credentials: { readAccessToken: async () => '' } as never,
      authorize: { authorize: async () => undefined } as never,
      httpClient: {} as never,
      device: { getHostType: () => 'web' } as never,
      worker: { computeMd5: async () => '' },
      kind: 'work',
    })
    await expect(oneDrive.connect?.()).resolves.toBe('not-supported')
  })
})
