import { describe, expect, it } from 'vitest'
import { chooseExportMime, extensionForImageMime } from '@/image/exportImageBlob'

describe('chooseExportMime', () => {
  it('keeps JPEG as JPEG and keeps formats that can be transparent as PNG', () => {
    expect(chooseExportMime('image/jpeg', true)).toBe('image/jpeg')
    expect(chooseExportMime('image/png', false)).toBe('image/png')
    expect(chooseExportMime('image/webp', false)).toBe('image/png')
    expect(chooseExportMime('image/gif', false)).toBe('image/png')
    expect(chooseExportMime('image/svg+xml', false)).toBe('image/png')
  })

  it('uses the pixel scan only when the source type is unknown', () => {
    expect(chooseExportMime(undefined, true)).toBe('image/png')
    expect(chooseExportMime('', false)).toBe('image/jpeg')
  })

  it('maps the encoded type to a file extension', () => {
    expect(extensionForImageMime('image/jpeg')).toBe('.jpg')
    expect(extensionForImageMime('image/png')).toBe('.png')
    expect(extensionForImageMime('image/webp')).toBe('.webp')
  })
})
