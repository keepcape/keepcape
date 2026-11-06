import { describe, expect, it, vi } from 'vitest'
import {
  isSvgImageBlob,
  prepareViewerImageSource,
  readNestedSvgImageHref,
  resolveSvgViewerBlob,
} from '@/mediaTypes/html/image/prepareViewerImageSource'

const svgWithNestedImage = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
  <image xlink:href="images/cover.jpg" width="100" height="80"/>
</svg>`

describe('prepareViewerImageSource', () => {
  it('reads the nested raster href from an SVG wrapper', () => {
    expect(readNestedSvgImageHref(svgWithNestedImage)).toBe('images/cover.jpg')
    expect(isSvgImageBlob(new Blob(['<svg/>'], { type: 'image/svg+xml' }))).toBe(true)
  })

  it('clones a live blob URL so the page blob is not reused', async () => {
    const cloned = 'blob:viewer-owned'
    const cloneReadyUrl = vi.fn(async () => cloned)
    const getFile = vi.fn()
    const result = await prepareViewerImageSource({
      liveAccessibleUrl: 'blob:page-image',
      fallbackWidth: 120,
      fallbackHeight: 80,
      fileRequestUrl: 'recindex-3',
      getFile,
      probeSize: async () => {
        throw new Error('should not probe')
      },
      cloneReadyUrl,
    })
    expect(cloneReadyUrl).toHaveBeenCalledWith('blob:page-image')
    expect(getFile).not.toHaveBeenCalled()
    expect(result).toEqual({ src: cloned, width: 120, height: 80 })
  })

  it('unpacks an SVG blob and loads the nested image', async () => {
    const files = new Map<string, Blob>([
      ['wrapper.svg', new Blob([svgWithNestedImage], { type: 'image/svg+xml' })],
      ['images/cover.jpg', new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' })],
    ])
    const result = await resolveSvgViewerBlob(
      files.get('wrapper.svg')!,
      async (href) => files.get(href),
      () => 'blob:unpacked-cover',
    )
    expect(result.src).toBe('blob:unpacked-cover')
  })

  it('falls back to DOM size when image size probing fails', async () => {
    const result = await prepareViewerImageSource({
      persistentUrl: 'https://example.com/cover.jpg',
      fallbackWidth: 640,
      fallbackHeight: 480,
      fileRequestUrl: 'cover.jpg',
      getFile: async () => {
        throw new Error('should not fetch')
      },
      probeSize: async () => {
        throw new Error('createImageBitmap failed')
      },
    })
    expect(result).toEqual({
      src: 'https://example.com/cover.jpg',
      width: 640,
      height: 480,
    })
  })

  it('loads a book file and unpacks SVG when no live URL is available', async () => {
    const files = new Map<string, Blob>([
      ['wrapper.svg', new Blob([svgWithNestedImage], { type: 'image/svg+xml' })],
      ['images/cover.jpg', new Blob([new Uint8Array([9, 8, 7])], { type: 'image/jpeg' })],
    ])
    const result = await prepareViewerImageSource({
      fallbackWidth: 200,
      fallbackHeight: 160,
      fileRequestUrl: 'wrapper.svg',
      getFile: async (url) => files.get(url),
      createObjectUrl: () => 'blob:unpacked-cover',
      probeSize: async () => {
        throw new Error('svg probe failed')
      },
    })
    expect(result.src).toBe('blob:unpacked-cover')
    expect(result.width).toBe(200)
    expect(result.height).toBe(160)
  })
})
