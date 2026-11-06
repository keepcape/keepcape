import { describe, expect, it } from 'vitest'
import {
  resolveBookTextDirection,
  resolveElementTextDirection,
  resolveReaderChromeDirection,
  resolveUiTextDirection,
} from '@/mediaTypes/html/flip/bookTextDirection'

describe('resolveBookTextDirection', () => {
  it('returns ltr when there is no html renderer', () => {
    expect(resolveBookTextDirection(null)).toBe('ltr')
    expect(resolveBookTextDirection({ getRenderer: () => undefined } as never)).toBe('ltr')
    expect(
      resolveBookTextDirection({
        getRenderer: () => ({ pagingNavigator: {} }),
      } as never),
    ).toBe('ltr')
  })

  it('reads the html renderer text direction', () => {
    expect(
      resolveBookTextDirection({
        getRenderer: () => ({
          styleProvider: {},
          layout: {},
          direction: 'rtl',
        }),
      } as never),
    ).toBe('rtl')
    expect(
      resolveBookTextDirection({
        getRenderer: () => ({
          styleProvider: {},
          layout: {},
          direction: 'ltr',
        }),
      } as never),
    ).toBe('ltr')
  })
})

describe('resolveReaderChromeDirection', () => {
  const htmlReader = (direction: 'ltr' | 'rtl') =>
    ({
      getRenderer: () => ({
        styleProvider: {},
        layout: {},
        direction,
      }),
    }) as never

  it('follows the document dir when the book is not explicitly rtl', () => {
    document.documentElement.setAttribute('dir', 'rtl')
    expect(resolveReaderChromeDirection(null)).toBe('rtl')
    expect(resolveReaderChromeDirection({ getRenderer: () => undefined } as never)).toBe('rtl')
    expect(resolveReaderChromeDirection(htmlReader('ltr'))).toBe('rtl')
    document.documentElement.removeAttribute('dir')
    expect(resolveReaderChromeDirection(htmlReader('ltr'))).toBe('ltr')
  })

  it('follows the book when the book is explicitly rtl', () => {
    document.documentElement.removeAttribute('dir')
    expect(resolveReaderChromeDirection(htmlReader('rtl'))).toBe('rtl')
    document.documentElement.setAttribute('dir', 'rtl')
    expect(resolveReaderChromeDirection(htmlReader('rtl'))).toBe('rtl')
    document.documentElement.removeAttribute('dir')
  })
})

describe('resolveUiTextDirection', () => {
  it('follows the document dir attribute', () => {
    document.documentElement.removeAttribute('dir')
    expect(resolveUiTextDirection()).toBe('ltr')
    document.documentElement.setAttribute('dir', 'rtl')
    expect(resolveUiTextDirection()).toBe('rtl')
    document.documentElement.removeAttribute('dir')
  })
})

describe('resolveElementTextDirection', () => {
  it('reads the computed direction of the element', () => {
    const el = document.createElement('div')
    el.dir = 'rtl'
    document.body.append(el)
    expect(resolveElementTextDirection(el)).toBe('rtl')
    el.remove()
    expect(resolveElementTextDirection(null)).toBe('ltr')
  })
})
