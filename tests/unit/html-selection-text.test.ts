import { getHtmlSelectionText } from '@/mediaTypes/html/getHtmlSelectionText'
import { afterEach, describe, expect, it } from 'vitest'

const selectAll = (root: Element) => {
  const range = root.ownerDocument.createRange()
  range.selectNodeContents(root)
  return range
}

const mount = (html: string) => {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.appendChild(root)
  return root
}

afterEach(() => {
  document.body.replaceChildren()
})

describe('getHtmlSelectionText', () => {
  it('turns newlines inside ordinary tags into spaces', () => {
    const root = mount('<p>hello\nworld</p>')
    expect(getHtmlSelectionText(selectAll(root))).toBe('hello world')
  })

  it('keeps newlines inside pre', () => {
    const root = mount('<pre>hello\nworld</pre>')
    expect(getHtmlSelectionText(selectAll(root))).toBe('hello\nworld')
  })

  it('keeps newlines inside textarea', () => {
    const root = mount('<textarea>hello\nworld</textarea>')
    expect(getHtmlSelectionText(selectAll(root))).toBe('hello\nworld')
  })

  it('keeps newlines when CSS white-space preserves them', () => {
    const root = mount('<div style="white-space: pre-wrap">hello\nworld</div>')
    expect(getHtmlSelectionText(selectAll(root))).toBe('hello\nworld')
  })

  it('only rewrites text-node newlines and still concatenates across tags', () => {
    const root = mount('<p>hello\nworld</p><p>next</p>')
    expect(getHtmlSelectionText(selectAll(root))).toBe('hello worldnext')
  })

  it('does not turn newlines between tags into spaces', () => {
    const root = mount('<p>hello</p>\n<p>world</p>')
    expect(getHtmlSelectionText(selectAll(root))).toBe('hello\nworld')
  })

  it('strips indent before the next line after a tag break', () => {
    const root = mount('<p>hello</p>\n  <p>world</p>')
    expect(getHtmlSelectionText(selectAll(root))).toBe('hello\nworld')
  })

  it('strips leading spaces at the start of the next paragraph', () => {
    const root = mount('<p>但现在没有飓风要来。</p>\n<p> 他望向天空</p>')
    expect(getHtmlSelectionText(selectAll(root))).toBe('但现在没有飓风要来。\n他望向天空')
  })

  it('keeps indented lines inside pre', () => {
    const root = mount('<pre>hello\n  world</pre>')
    expect(getHtmlSelectionText(selectAll(root))).toBe('hello\n  world')
  })

  it('rewrites a partial text-node selection', () => {
    const root = mount('<p>ab\ncd</p>')
    const text = root.querySelector('p')?.firstChild as Text
    const range = root.ownerDocument.createRange()
    range.setStart(text, 1)
    range.setEnd(text, 4)
    expect(getHtmlSelectionText(range)).toBe('b c')
  })

  it('skips display:none ST when the range also covers visible MT', () => {
    const root = mount(
      '<p><st style="display:none">最佳旅游时间</st><mt>Best time to visit</mt></p>',
    )
    expect(getHtmlSelectionText(selectAll(root))).toBe('Best time to visit')
  })

  it('skips visibility:hidden ancestors', () => {
    const root = mount('<p><span style="visibility:hidden">hidden</span>visible</p>')
    expect(getHtmlSelectionText(selectAll(root))).toBe('visible')
  })

  it('returns an empty string when the caret is inside a hidden node', () => {
    const root = mount('<p><st style="display:none">最佳旅游时间</st></p>')
    const text = root.querySelector('st')?.firstChild as Text
    const range = root.ownerDocument.createRange()
    range.setStart(text, 0)
    range.setEnd(text, text.data.length)
    expect(getHtmlSelectionText(range)).toBe('')
  })
})
