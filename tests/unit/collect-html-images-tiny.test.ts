import { describe, expect, it } from 'vitest'
import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'
import {
  collectHtmlDocImages,
  getHtmlImageAccessibleUrl,
  getHtmlImageUrl,
  isPreviewableHtmlImage,
  isTinyDisplayedHtmlImage,
} from '@/mediaTypes/html/image/collectHtmlImages'

const sizedImage = (
  tag: 'img' | 'image',
  width: number,
  height: number,
  src: string,
  owner: Document = document,
) => {
  const element =
    tag === 'img'
      ? owner.createElement('img')
      : owner.createElementNS('http://www.w3.org/2000/svg', 'image')
  if (tag === 'img') {
    element.setAttribute('src', src)
  } else {
    element.setAttribute('href', src)
  }
  Object.defineProperty(element, 'clientWidth', { value: width })
  Object.defineProperty(element, 'clientHeight', { value: height })
  return element
}

describe('tiny html image filter', () => {
  it('treats displayed 50px-or-smaller images as decorations', () => {
    expect(isTinyDisplayedHtmlImage(sizedImage('img', 40, 120, 'icon.png'))).toBe(true)
    expect(isTinyDisplayedHtmlImage(sizedImage('img', 200, 40, 'rule.png'))).toBe(true)
    expect(isTinyDisplayedHtmlImage(sizedImage('img', 200, 160, 'photo.jpg'))).toBe(false)
    expect(isTinyDisplayedHtmlImage(sizedImage('img', 0, 0, 'pending.jpg'))).toBe(false)
  })

  it('does not reuse a display-sized bitmap as the original image', () => {
    const image = document.createElement('img')
    image.setAttribute('src', 'blob:display-sized')
    image.setAttribute('data-src', 'images/photo.jpg')
    image.setAttribute('data-display-bitmap', 'true')
    expect(getHtmlImageAccessibleUrl(image)).toBe('')
    expect(getHtmlImageUrl(image)).toBe('images/photo.jpg')
  })

  it('prefers a ready blob href on SVG image elements', () => {
    const image = document.createElementNS('http://www.w3.org/2000/svg', 'image')
    image.setAttribute('xlink:href', 'images/cover.jpg')
    image.setAttribute('href', 'blob:resolved-cover')
    expect(getHtmlImageAccessibleUrl(image)).toBe('blob:resolved-cover')
  })

  it('skips tiny decorations when collecting viewer images', async () => {
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const frameDoc = frame.contentDocument
    if (!frameDoc) {
      throw new Error('iframe document is missing')
    }
    const container = frameDoc.createElement('div')
    const tiny = sizedImage('img', 24, 24, 'icon.png', frameDoc)
    const photo = sizedImage('img', 240, 180, 'photo.jpg', frameDoc)
    const plate = sizedImage('image', 320, 200, 'plate.jpg', frameDoc)
    container.append(tiny, photo, plate)
    frameDoc.body.append(container)
    const doc = {
      url: 'chapter.xhtml',
      getLoadStatus: () => 'success',
      getContentContainer: () => container,
      getVirtualContentContainer: async () => container,
    } as unknown as IHtmlDocument

    try {
      const images = await collectHtmlDocImages(doc, { minWidth: 0, minHeight: 0 })
      expect(images.map((item) => item.imageUrl)).toEqual(['photo.jpg', 'plate.jpg'])
      expect(isPreviewableHtmlImage(tiny, 0, 0)).toBe(false)
      expect(isPreviewableHtmlImage(photo, 0, 0)).toBe(true)
    } finally {
      frame.remove()
    }
  })
})
