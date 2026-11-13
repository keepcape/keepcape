import { describe, expect, it } from 'vitest'
import { hasOfficialCloudFile, isUnsyncedResource, officialCloudFileSize } from '@/bookshelf/syncStatus'
import type { BookshelfItem } from '@/bookshelf/types'

const book = (overrides: Partial<BookshelfItem> = {}): BookshelfItem => ({
  fileName: 'a.epub',
  ...overrides,
})

describe('isUnsyncedResource', () => {
  it('treats import source and a bare OSS id as unsynced', () => {
    expect(isUnsyncedResource({})).toBe(true)
    expect(isUnsyncedResource(book({ from: 'local' }))).toBe(true)
    expect(isUnsyncedResource(book({ from: 'googledrive' }))).toBe(true)
    expect(isUnsyncedResource(book({ from: 'onedrive' }), 'all')).toBe(true)
    expect(isUnsyncedResource(book({ customFileId: 'drive-1' }))).toBe(true)
    expect(isUnsyncedResource(book({ customFileId: '' }))).toBe(true)
    expect(isUnsyncedResource(book({ remoteResourceId: 'oss-9' }))).toBe(true)
    expect(isUnsyncedResource(book({ remoteResourceId: '  ' }))).toBe(true)
    expect(isUnsyncedResource(book({ fileSynced: false }))).toBe(true)
  })

  it('treats fileSynced as synced when every book is in scope', () => {
    expect(isUnsyncedResource(book({ fileSynced: true }))).toBe(false)
    expect(isUnsyncedResource(book({ from: 'local', fileSynced: true }))).toBe(false)
    expect(
      isUnsyncedResource(
        book({ from: 'googledrive', customFileId: 'drive-1', remoteResourceId: 'oss-9', fileSynced: true }),
      ),
    ).toBe(false)
  })

  it('treats an unmarked book as unsynced in selected scope', () => {
    expect(isUnsyncedResource(book({ fileSynced: true }), 'selected')).toBe(true)
    expect(isUnsyncedResource(book({ fileSynced: true, allowSync: true }), 'selected')).toBe(false)
    expect(
      isUnsyncedResource(
        book({ from: 'googledrive', customFileId: 'drive-1', allowSync: true }),
        'selected',
      ),
    ).toBe(true)
  })

  it('treats an opted-out book as unsynced even when the file was synced', () => {
    expect(isUnsyncedResource(book({ fileSynced: true, allowSync: false }), 'all')).toBe(true)
  })
})

describe('hasOfficialCloudFile', () => {
  it('reads a non-empty official OSS id', () => {
    expect(hasOfficialCloudFile({ remoteResourceId: 'oss-9' })).toBe(true)
    expect(hasOfficialCloudFile({ remoteResourceId: '  ' })).toBe(false)
    expect(hasOfficialCloudFile({})).toBe(false)
  })

  it('uses size only when the official file is present', () => {
    expect(officialCloudFileSize({ remoteResourceId: 'oss-9', size: 250 })).toBe(250)
    expect(officialCloudFileSize({ size: 250 })).toBe(0)
  })
})
