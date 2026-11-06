import { MemoryByteSource } from '@foxycape/core/kernal/io/MemoryByteSource'
import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { describe, expect, it } from 'vitest'
import {
  googleDriveMediaUrl,
  isSupportedGoogleDriveName,
  supportedGoogleDriveMimeTypes,
} from '@/bookshelf/google-drive/googleDrive'
import {
  googleDriveRequestOptions,
  isGoogleDriveUnauthorized,
} from '@/bookshelf/google-drive/googleDriveAuth'
import { computeMd5 } from '@/crypto/MD5'
import { simpleIdFromByteSource } from '@/mediaTypes/simpleIdSample'

describe('google drive import', () => {
  it('builds a media url without putting the raw id in the path', () => {
    expect(googleDriveMediaUrl('abc/123')).toBe(
      'https://www.googleapis.com/drive/v3/files/abc%2F123?alt=media',
    )
  })

  it('hashes a short file in full and samples a larger file', async () => {
    const short = new Uint8Array([1, 2, 3, 4])
    const shortId = await simpleIdFromByteSource(new MemoryByteSource(short), computeMd5)
    expect(shortId).toBe(await computeMd5(new Blob([short])))

    const size = 3 * 1024 * 1024 + 8
    const sample = 1024 * 1024
    const large = new Uint8Array(size)
    large[0] = 7
    large[Math.floor((size - sample) / 2)] = 8
    large[size - 1] = 9
    const middleStart = Math.floor((size - sample) / 2)
    const parts = [
      large.subarray(0, sample),
      large.subarray(middleStart, middleStart + sample),
      large.subarray(size - sample),
      new TextEncoder().encode(String(size)),
    ]
    const largeId = await simpleIdFromByteSource(new MemoryByteSource(large), computeMd5)
    expect(largeId).toBe(await computeMd5(new Blob(parts)))
    expect(largeId).not.toBe(await computeMd5(new Blob([large])))
  })

  it('keeps supported book names and maps their mime types', () => {
    const extensions = ['.epub', '.pdf']
    expect(isSupportedGoogleDriveName('Story.EPUB', extensions)).toBe(true)
    expect(isSupportedGoogleDriveName('notes.zip', extensions)).toBe(false)
    expect(isSupportedGoogleDriveName('folder', extensions)).toBe(false)
    const mimeTypes = supportedGoogleDriveMimeTypes(extensions)
    expect(mimeTypes).toContain('application/epub+zip')
    expect(mimeTypes).toContain('application/pdf')
    expect(mimeTypes).toContain('application/octet-stream')
  })

  it('attaches the bearer token and recognizes an expired token', () => {
    const options = googleDriveRequestOptions(new FileUrlParserOptions(), 'token-1')
    expect(options.authorizationKey).toBe('Authorization')
    expect(options.authorizationValue).toBe('Bearer token-1')
    expect(isGoogleDriveUnauthorized(new Error('Unauthorized! status: 401'))).toBe(true)
    expect(isGoogleDriveUnauthorized(new Error('File not found! status: 404'))).toBe(false)
  })
})
