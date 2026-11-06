import { describe, expect, it } from 'vitest'
import {
  createOpenOptions,
  hasRemoteOpenIdentity,
  openFileMetaFrom,
  openMetadataFrom,
  openRemoteFrom,
} from '@/reader/openSource'

describe('openRemoteFrom', () => {
  it('copies a non-empty official OSS id', () => {
    expect(openRemoteFrom({ remoteResourceId: 'oss-9' })).toEqual({
      remoteResourceId: 'oss-9',
    })
    expect(openRemoteFrom({ remoteResourceId: '' })).toEqual({})
    expect(openRemoteFrom({})).toEqual({})
  })
})

describe('hasRemoteOpenIdentity', () => {
  it('is true only when remoteResourceId is present', () => {
    expect(hasRemoteOpenIdentity({ remoteResourceId: 'oss-9' })).toBe(true)
    expect(hasRemoteOpenIdentity({ remoteResourceId: '' })).toBe(false)
    expect(hasRemoteOpenIdentity({ simpleId: 'simple-1' })).toBe(false)
    expect(hasRemoteOpenIdentity({})).toBe(false)
  })
})

describe('openMetadataFrom', () => {
  it('copies a metadata object', () => {
    const metadata = { title: '用户书名', author: 'Alice' }
    expect(openMetadataFrom({ metadata })).toEqual({ metadata })
    expect(openMetadataFrom({})).toEqual({})
  })
})

describe('openFileMetaFrom', () => {
  it('copies fileName and extension', () => {
    expect(openFileMetaFrom({ fileName: 'demo.epub', extension: '.epub' })).toEqual({
      fileName: 'demo.epub',
      extension: '.epub',
    })
    expect(openFileMetaFrom({ fileName: '', extension: '.epub' })).toEqual({
      extension: '.epub',
    })
    expect(openFileMetaFrom({})).toEqual({})
    expect(openFileMetaFrom({ fileName: 'demo.epub', extension: '.epub', fileSize: 42 })).toEqual({
      fileName: 'demo.epub',
      extension: '.epub',
      fileSize: 42,
    })
  })
})

describe('createOpenOptions', () => {
  it('keeps a stored id on the open options', () => {
    const options = createOpenOptions('/books/a.epub', { id: 'simple-1' })
    expect(options.id).toBe('simple-1')
    expect(options.fileName).toBe('a.epub')
  })

  it('keeps bookshelf metadata overlay on the open options', () => {
    const metadata = { title: '用户书名', author: 'Alice' }
    const options = createOpenOptions('/books/a.epub', {
      id: 'simple-1',
      ...openMetadataFrom({ metadata }),
    })
    expect(options.metadata).toEqual(metadata)
    expect(options.id).toBe('simple-1')
  })

  it('does not copy a remote OSS id onto OpenOptions', () => {
    const options = createOpenOptions(undefined, {
      id: 'simple-1',
      extension: '.epub',
    })
    expect(options.id).toBe('simple-1')
    expect(options).not.toHaveProperty('remoteResourceId')
    expect(openRemoteFrom({ remoteResourceId: 'oss-9' })).toEqual({
      remoteResourceId: 'oss-9',
    })
  })
})
