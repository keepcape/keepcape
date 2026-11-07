import { describe, expect, it } from 'vitest'
import { hasOfficialCloudFile, isUnsyncedResource, officialCloudFileSize } from '@/bookshelf/syncStatus'

describe('isUnsyncedResource', () => {
  it('treats missing or local sources as unsynced', () => {
    expect(isUnsyncedResource({})).toBe(true)
    expect(isUnsyncedResource({ from: 'local' })).toBe(true)
  })

  it('treats cloud sources as synced when every book is in scope', () => {
    expect(isUnsyncedResource({ from: 'googledrive' })).toBe(false)
    expect(isUnsyncedResource({ from: 'onedrive' }, 'all')).toBe(false)
  })

  it('treats an unmarked netdisk book as unsynced in selected scope', () => {
    expect(isUnsyncedResource({ from: 'googledrive', customFileId: 'drive-1' }, 'selected')).toBe(true)
    expect(
      isUnsyncedResource({ from: 'googledrive', customFileId: 'drive-1', allowSync: true }, 'selected'),
    ).toBe(false)
  })

  it('treats an opted-out book as unsynced even when a cloud file exists', () => {
    expect(isUnsyncedResource({ from: 'local', remoteResourceId: 'oss-9', allowSync: false }, 'all')).toBe(true)
  })

  it('treats a local book with an official OSS id as synced', () => {
    expect(isUnsyncedResource({ from: 'local', remoteResourceId: 'oss-9' })).toBe(false)
    expect(isUnsyncedResource({ from: 'local', remoteResourceId: '  ' })).toBe(true)
  })

  it('treats a local book with a drive file id as synced', () => {
    expect(isUnsyncedResource({ from: 'local', customFileId: 'drive-1' })).toBe(false)
    expect(isUnsyncedResource({ from: 'local', customFileId: '' })).toBe(true)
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
