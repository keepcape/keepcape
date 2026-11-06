import { describe, expect, it } from 'vitest'
import {
  decodePercentEncodedFileUrlIfNeeded,
  toFileChunkPath,
} from '../../src-capacitor/src/fileNames'

const encodedCacheUrl =
  'file:///data/user/0/com.keepcape.reader/files/cache/%E3%80%8A%E5%86%B2%E7%AA%81%EF%BC%88%E7%AC%AC2%E7%89%88%EF%BC%89%E3%80%8B-0340b.epub'
const decodedCacheUrl =
  'file:///data/user/0/com.keepcape.reader/files/cache/《冲突（第2版）》-0340b.epub'

describe('decodePercentEncodedFileUrlIfNeeded', () => {
  it('decodes a Capacitor getUri file URL with a Chinese filename', () => {
    expect(decodePercentEncodedFileUrlIfNeeded(encodedCacheUrl)).toBe(decodedCacheUrl)
  })

  it('leaves content URIs unchanged', () => {
    const uri = 'content://com.android.providers.media.documents/document/document%3A12'
    expect(decodePercentEncodedFileUrlIfNeeded(uri)).toBe(uri)
  })

  it('leaves an already-decoded file URL unchanged', () => {
    expect(decodePercentEncodedFileUrlIfNeeded(decodedCacheUrl)).toBe(decodedCacheUrl)
  })
})

describe('toFileChunkPath', () => {
  it('decodes Android file URLs so FileChunk does not double-encode %', () => {
    const path = toFileChunkPath(encodedCacheUrl, 'android')
    expect(path).toBe(decodedCacheUrl)
    expect(encodeURIComponent(path)).not.toContain('%25E3')
    expect(encodeURIComponent(path)).toContain('%E3%80%8A')
  })

  it('strips file:/// on iOS after decoding', () => {
    expect(toFileChunkPath(encodedCacheUrl, 'ios')).toBe(
      'data/user/0/com.keepcape.reader/files/cache/《冲突（第2版）》-0340b.epub',
    )
  })
})
