import { describe, expect, it } from 'vitest'
import {
  getHandleFileName,
  isLocalFilePath,
  isNativeFileUri,
  toOsFilePath,
} from '@/bookshelf/fileHandle'

describe('isLocalFilePath', () => {
  it('accepts Windows drive paths and file URLs', () => {
    expect(isLocalFilePath('H:\\BaiduNetdiskWorkspace\\test\\epub\\book.epub')).toBe(true)
    expect(isLocalFilePath('H:/BaiduNetdiskWorkspace/test/epub/book.epub')).toBe(true)
    expect(isLocalFilePath('file:///H:/a/book.epub')).toBe(true)
    expect(isLocalFilePath('file:/H:/a/b.epub')).toBe(true)
    expect(isNativeFileUri('content://com.android.providers.downloads.documents/document/msf:12')).toBe(
      true,
    )
    expect(isLocalFilePath('content://com.android.providers.downloads.documents/document/msf:12')).toBe(
      true,
    )
  })

  it('does not treat web asset paths as local files', () => {
    expect(isLocalFilePath('/static/sample.epub')).toBe(false)
    expect(isLocalFilePath('https://example.com/book.epub')).toBe(false)
  })
})

describe('toOsFilePath', () => {
  it('keeps a raw Windows path unchanged', () => {
    expect(toOsFilePath('H:\\Baidu\\test\\四川.epub')).toBe('H:\\Baidu\\test\\四川.epub')
  })

  it('decodes a standard file URL to a Windows path', () => {
    expect(toOsFilePath('file:///H:/a/%E5%9B%9B.epub')).toBe('H:\\a\\四.epub')
  })

  it('normalizes a malformed file:/ drive URL', () => {
    expect(toOsFilePath('file:/H:/a/b.epub')).toBe('H:\\a\\b.epub')
  })

  it('normalizes file:// with the drive as host', () => {
    expect(toOsFilePath('file://H:/Baidu/book.epub')).toBe('H:\\Baidu\\book.epub')
  })

  it('decodes a percent-encoded Chinese file name', () => {
    const encoded = encodeURIComponent('四川深度游Follow Me.epub')
    expect(toOsFilePath(`file:///H:/BaiduNetdiskWorkspace/test/epub/${encoded}`)).toBe(
      'H:\\BaiduNetdiskWorkspace\\test\\epub\\四川深度游Follow Me.epub',
    )
  })

  it('uses the decoded name for handle file names', () => {
    expect(getHandleFileName('file:///H:/a/%E5%9B%9B.epub')).toBe('四.epub')
  })
})
