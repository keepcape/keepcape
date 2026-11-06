import { describe, expect, it } from 'vitest'
import { collectHtmlSpineBreaks, inferWeakSpineBreaks } from '@/mediaTypes/html/text/htmlSpineBreaks'

const parseBody = (html: string) =>
  new DOMParser().parseFromString(`<html><body>${html}</body></html>`, 'text/html').body

describe('collectHtmlSpineBreaks', () => {
  it('does not split on a newline inside one block', () => {
    const body = parseBody('<p>Hello\nWorld。</p>')
    expect(body.textContent).toBe('Hello\nWorld。')
    expect(collectHtmlSpineBreaks(body)).toEqual([])
  })

  it('records a break between sibling block elements', () => {
    const body = parseBody('<p>A</p><p>B</p>')
    expect(body.textContent).toBe('AB')
    expect(collectHtmlSpineBreaks(body)).toEqual([1])
  })

  it('records a break at br without adding characters', () => {
    const body = parseBody('<p>Hello<br>World</p>')
    expect(body.textContent).toBe('HelloWorld')
    expect(collectHtmlSpineBreaks(body)).toEqual([5])
  })
})

describe('inferWeakSpineBreaks', () => {
  it('treats blank lines as breaks and ignores a single newline', () => {
    expect(inferWeakSpineBreaks('Hello\nWorld')).toEqual([])
    expect(inferWeakSpineBreaks('Hello\n\nWorld')).toEqual([7])
  })
})
