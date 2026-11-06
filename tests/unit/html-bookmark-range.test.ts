import { describe, expect, it } from 'vitest'
import {
  collectBookmarkCoverage,
  createBookmarkRangeFromElements,
  isProgressInVisibleRange,
} from '@/mediaTypes/html/marker/htmlBookmarkRange'
import { contentRangeToDomRange, rangeToReflowableContentRange } from '@/mediaTypes/html/marker/HtmlTextHighlighter'

const mount = (html: string) => {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.appendChild(root)
  return root
}

describe('htmlBookmarkRange', () => {
  it('matches progress inside the visible range and swaps inverted bounds', () => {
    expect(isProgressInVisibleRange(0.2, 0.1, 0.3)).toBe(true)
    expect(isProgressInVisibleRange(0.2, 0.3, 0.1)).toBe(true)
    expect(isProgressInVisibleRange(0.4, 0.1, 0.3)).toBe(false)
  })

  it('collects the first image url from a visible image-only block', () => {
    const root = mount('<p><img data-src="images/cover.jpg" src="blob:preview" alt=""></p>')
    const coverage = collectBookmarkCoverage([root.querySelector('p')!])
    expect(coverage.imageUrl).toBe('images/cover.jpg')
    expect(coverage.text).toBe('')
    root.remove()
  })

  it('keeps both image and nearby text in the bookmark range', () => {
    const root = mount('<div><img data-src="a.png" src="a.png"><p>A short caption about the figure</p></div>')
    const draft = createBookmarkRangeFromElements(document, [
      root.querySelector('img')!,
      root.querySelector('p')!,
    ])
    expect(draft?.imageUrl).toBe('a.png')
    expect(draft?.text.length).toBeGreaterThan(0)
    expect(draft?.range.collapsed).toBe(false)
    root.remove()
  })

  it('turns newlines inside ordinary tags into spaces for bookmark text', () => {
    const root = mount('<p>hello\nworld</p>')
    const draft = createBookmarkRangeFromElements(document, [root.querySelector('p')!])
    expect(draft?.text).toBe('hello world')
    root.remove()
  })

  it('starts bookmark text at a visible offset instead of the paragraph start', () => {
    const root = mount('<p>hidden prefix visible bookmark words continue past the limit</p>')
    const paragraph = root.querySelector('p')!
    const start = (paragraph.textContent ?? '').indexOf('visible')
    const draft = createBookmarkRangeFromElements(document, [paragraph], { startTextOffset: start })
    expect(draft?.text).toBe('visible bookmark words')
    expect(draft?.range.startOffset).toBe(start)
    root.remove()
  })

  it('continues the bookmark excerpt into the next block when the visible tail is short', () => {
    const root = mount('<div><p>HIDDEN visible</p><p>second block text follows here</p></div>')
    const first = root.querySelector('p')!
    const start = (first.textContent ?? '').indexOf('visible')
    const draft = createBookmarkRangeFromElements(document, [first], { startTextOffset: start })
    expect(draft?.text.startsWith('visible')).toBe(true)
    expect(draft?.text.includes('HIDDEN')).toBe(false)
    expect(draft?.text.includes('second')).toBe(true)
    root.remove()
  })

  it('restores an image-only content range to a non-collapsed DOM range', () => {
    const root = mount('<article><img id="only" data-src="solo.png" src="solo.png"></article>')
    const img = root.querySelector('img')!
    const live = document.createRange()
    live.selectNode(img)
    const contentRange = rangeToReflowableContentRange(live, root)
    expect(contentRange).toBeTruthy()
    const restored = contentRangeToDomRange(document, root, contentRange!)
    expect(restored?.collapsed).toBe(false)
    expect(restored?.intersectsNode(img)).toBe(true)
    root.remove()
  })
})
