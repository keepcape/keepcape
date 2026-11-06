import { wrapFloatingTextNodes } from '@foxycape/core/kernal/html/manipulator'
import { afterEach, describe, expect, it } from 'vitest'
import {
  getInsertAfterElementForTranslate,
  getLines,
  sanitizeTranslateAnchorArtifacts,
} from '@/mediaTypes/html/fulltext/innerText'
import {
  encodeLineMarkup,
  fillMtElement,
  hydrateLineMarkup,
  type InlineMark,
} from '@/mediaTypes/html/fulltext/inlineMarkup'

const mount = (html: string) => {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.appendChild(root)
  return root
}

const firstContentLine = (root: Element) => {
  const line = getLines(root).find((item) => item.text.trim())
  if (!line) {
    throw new Error('expected a content line')
  }
  return line
}

afterEach(() => {
  document.body.replaceChildren()
})

describe('encodeLineMarkup', () => {
  it('keeps a nested a > b sentence as one tagged string', () => {
    const root = mount('<p>Click <a href="/x"><b>here</b></a> now</p>')
    const encoded = encodeLineMarkup(firstContentLine(root))
    expect(encoded.taggedText).toBe('Click <x0><x1>here</x1></x0> now')
    expect(encoded.marks[0]).toMatchObject({ id: 0, tagName: 'a', attrs: { href: '/x' } })
    expect(encoded.marks[1]).toMatchObject({ id: 1, tagName: 'b', attrs: {} })
  })

  it('wraps a line that is entirely a link', () => {
    const root = mount('<p><a href="/ch2" title="next">Chapter Two</a></p>')
    const encoded = encodeLineMarkup(firstContentLine(root))
    expect(encoded.taggedText).toBe('<x0>Chapter Two</x0>')
    expect(encoded.marks[0]?.attrs).toEqual({ href: '/ch2', title: 'next' })
  })

  it('treats ST wrappers as transparent', () => {
    const root = mount('<p>Click <a href="/x">here</a> now</p>')
    wrapFloatingTextNodes(root.ownerDocument, true)
    const encoded = encodeLineMarkup(firstContentLine(root))
    expect(encoded.taggedText).toBe('Click <x0>here</x0> now')
    expect(encoded.marks[0]?.attrs.href).toBe('/x')
  })

  it('does not keep javascript hrefs', () => {
    const root = mount('<p>Go <a href="javascript:alert(1)">here</a></p>')
    const encoded = encodeLineMarkup(firstContentLine(root))
    expect(encoded.marks[0]?.attrs.href).toBeUndefined()
  })
})

describe('hydrateLineMarkup', () => {
  const linkMarks: InlineMark[] = [
    { id: 0, tagName: 'a', attrs: { href: '/x' } },
    { id: 1, tagName: 'b', attrs: {} },
  ]

  it('restores nested markup and the original href', () => {
    const nodes = hydrateLineMarkup(
      document,
      '现在点击 <x0><x1>这里</x1></x0>',
      linkMarks,
    )
    const wrap = document.createElement('div')
    wrap.append(...nodes)
    const anchor = wrap.querySelector('a')
    expect(anchor?.getAttribute('href')).toBe('/x')
    expect(anchor?.querySelector('b')?.textContent).toBe('这里')
    expect(wrap.textContent).toBe('现在点击 这里')
  })

  it('keeps a reordered placeholder at the start of the sentence', () => {
    const marks: InlineMark[] = [{ id: 0, tagName: 'a', attrs: { href: '/x' } }]
    const nodes = hydrateLineMarkup(document, '<x0>这里</x0> 现在点击', marks)
    const wrap = document.createElement('div')
    wrap.append(...nodes)
    expect(wrap.firstElementChild?.tagName).toBe('A')
    expect(wrap.firstElementChild?.getAttribute('href')).toBe('/x')
    expect(wrap.textContent).toBe('这里 现在点击')
  })

  it('falls back to plain text when placeholders are dropped', () => {
    const nodes = hydrateLineMarkup(document, '现在点击这里', linkMarks)
    expect(nodes).toHaveLength(1)
    expect(nodes[0]?.nodeType).toBe(Node.TEXT_NODE)
    expect(nodes[0]?.textContent).toBe('现在点击这里')
  })

  it('strips broken placeholders instead of writing them into the DOM', () => {
    const nodes = hydrateLineMarkup(document, '现在 <x0>点击</x1>', linkMarks)
    expect(nodes).toHaveLength(1)
    expect(nodes[0]?.textContent).toBe('现在 点击')
  })
})

describe('getInsertAfterElementForTranslate', () => {
  it('places MT after the wrapping anchor, not inside it', () => {
    const root = mount('<p><a id="sub23" href="catalog.html#sub23">巴适的天府之国</a></p>')
    wrapFloatingTextNodes(root.ownerDocument, true)
    const line = firstContentLine(root)
    const insertAfter = getInsertAfterElementForTranslate(line)
    expect(insertAfter?.tagName.toLowerCase()).toBe('a')
    expect(insertAfter?.getAttribute('href')).toBe('catalog.html#sub23')

    const mt = document.createElement('mt')
    fillMtElement(mt, line, '<x0>A truly perfect land of abundance</x0>')
    insertAfter?.insertAdjacentElement('afterend', mt)

    expect(root.querySelector('a a')).toBeNull()
    expect(mt.parentElement?.tagName.toLowerCase()).toBe('p')
    expect(mt.querySelector('a')?.getAttribute('href')).toBe('catalog.html#sub23')
    expect(mt.textContent).toBe('A truly perfect land of abundance')
  })

  it('places MT after a wrapping bold, not inside it', () => {
    const root = mount(
      '<p data-initial-index="25"><b data-initial-index="26"><st>最佳旅游时间</st></b></p>',
    )
    wrapFloatingTextNodes(root.ownerDocument, true)
    const line = firstContentLine(root)
    const insertAfter = getInsertAfterElementForTranslate(line)
    expect(insertAfter?.tagName.toLowerCase()).toBe('b')
    expect(insertAfter?.getAttribute('data-initial-index')).toBe('26')

    const mt = document.createElement('mt')
    fillMtElement(mt, line, '<x0>Best time to visit</x0>')
    insertAfter?.insertAdjacentElement('afterend', mt)

    expect(root.querySelector('b mt')).toBeNull()
    expect(mt.previousElementSibling).toBe(insertAfter)
    expect(mt.querySelector('b')?.textContent).toBe('Best time to visit')
  })
})

describe('sanitizeTranslateAnchorArtifacts', () => {
  it('converges a dirty chapter-title DOM to one external MT', () => {
    const root = mount(`
      <p class="chapterTitle" data-initial-index="8">
        <a id="sub46" href="catalog.html#sub46" data-initial-index="7">
          <st>五明佛学院</st>
          <mt data-mt-initial-index="8"></mt>
        </a>
        <a href="catalog.html#sub46"><st>Larung Gar Five-Color Buddhist Academy</st></a>
        <mt data-mt-initial-index="7"><a href="catalog.html#sub46">Larung Gar Five-Color Buddhist Academy</a></mt>
      </p>
    `)
    wrapFloatingTextNodes(root.ownerDocument, true)
    const source = root.querySelector('#sub46')
    expect(source).toBeTruthy()
    sanitizeTranslateAnchorArtifacts(source!)

    expect(root.querySelector('a mt')).toBeNull()
    expect(root.querySelector('#sub46')?.nextElementSibling?.tagName.toLowerCase()).toBe('mt')
    expect(root.querySelectorAll('p > a')).toHaveLength(1)

    const line = getLines(root, ['mt']).find((item) => item.text.trim())
    expect(line).toBeTruthy()
    const insertAfter = getInsertAfterElementForTranslate(line!)
    expect(insertAfter?.id).toBe('sub46')

    const mt = root.querySelector('mt')
    fillMtElement(mt!, line!, '<x0>Larung Gar Five-Color Buddhist Academy</x0>')
    expect(root.querySelector('a a')).toBeNull()
    expect(mt?.querySelector('a')?.getAttribute('href')).toBe('catalog.html#sub46')
    expect(mt?.textContent).toBe('Larung Gar Five-Color Buddhist Academy')
    expect(root.querySelectorAll('mt')).toHaveLength(1)
  })
})

describe('fillMtElement', () => {
  it('does not reconstruct anchors when MT is still inside a link', () => {
    const root = mount('<p><a href="/x">Chapter Two</a></p>')
    const line = firstContentLine(root)
    const mt = document.createElement('mt')
    root.querySelector('a')?.append(mt)
    fillMtElement(mt, line, '<x0>第二章</x0>')
    expect(mt.querySelector('a')).toBeNull()
    expect(mt.textContent).toBe('第二章')
  })

  it('writes reconstructed links into MT', () => {
    const root = mount('<p>Click <a href="/x" target="_blank" rel="noopener"><b>here</b></a> now</p>')
    const line = firstContentLine(root)
    const mt = document.createElement('mt')
    fillMtElement(mt, line, '现在点击 <x0><x1>这里</x1></x0>')
    const anchor = mt.querySelector('a')
    expect(anchor?.getAttribute('href')).toBe('/x')
    expect(anchor?.getAttribute('target')).toBe('_blank')
    expect(anchor?.getAttribute('rel')).toBe('noopener')
    expect(anchor?.querySelector('b')?.textContent).toBe('这里')
  })
})
