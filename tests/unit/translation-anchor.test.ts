import { afterEach, describe, expect, it } from 'vitest'
import { isHtmlElement } from '@foxycape/core/kernal/html/realm'
import { resolveVisibleTranslationAnchor } from '@foxycape/core/kernal/html/translationAnchor'

afterEach(() => {
  document.body.replaceChildren()
})

describe('isHtmlElement', () => {
  it('accepts an element via its own window HTMLElement', () => {
    const el = document.createElement('div')
    expect(isHtmlElement(el)).toBe(true)
    expect(el instanceof el.ownerDocument.defaultView!.HTMLElement).toBe(true)
  })
})

describe('resolveVisibleTranslationAnchor', () => {
  it('maps a hidden ST to the paired visible MT', () => {
    const root = document.createElement('div')
    root.innerHTML =
      '<st data-initial-index="7" style="display:none">source</st><mt data-mt-initial-index="7">translation</mt>'
    document.body.appendChild(root)
    const st = root.querySelector('st')
    const mt = root.querySelector('mt')
    expect(resolveVisibleTranslationAnchor(st)).toBe(mt)
  })

  it('maps a hidden MT to the paired visible ST', () => {
    const root = document.createElement('div')
    root.innerHTML =
      '<st data-initial-index="7">source</st><mt data-mt-initial-index="7" style="display:none">translation</mt>'
    document.body.appendChild(root)
    const st = root.querySelector('st')
    const mt = root.querySelector('mt')
    expect(resolveVisibleTranslationAnchor(mt)).toBe(st)
  })

  it('keeps a visible element unchanged', () => {
    const root = document.createElement('div')
    root.innerHTML = '<p data-initial-index="3">keep</p>'
    document.body.appendChild(root)
    const p = root.querySelector('p')
    expect(resolveVisibleTranslationAnchor(p)).toBe(p)
  })

  it('maps a visible bold with only hidden ST to the paired MT', () => {
    const root = document.createElement('div')
    root.innerHTML =
      '<b data-initial-index="26"><st style="display:none">最佳旅游时间</st></b><mt data-mt-initial-index="26">Best time to visit</mt>'
    document.body.appendChild(root)
    const bold = root.querySelector('b')
    const mt = root.querySelector('mt')
    expect(resolveVisibleTranslationAnchor(bold)).toBe(mt)
  })

  it('maps a hidden ST without its own index via the parent initial index', () => {
    const root = document.createElement('div')
    root.innerHTML =
      '<b data-initial-index="26"><st style="display:none">最佳旅游时间</st></b><mt data-mt-initial-index="26">Best time to visit</mt>'
    document.body.appendChild(root)
    const st = root.querySelector('st')
    const mt = root.querySelector('mt')
    expect(resolveVisibleTranslationAnchor(st)).toBe(mt)
  })
})
