import { describe, expect, it } from 'vitest'
import { redirectTarget } from '../../src-capacitor/src/httpRedirect'

const searchUrl = 'http://m.gutenberg.org/ebooks/search.opds/?query=city'

describe('redirectTarget', () => {
  it('follows an absolute https Location', () => {
    expect(
      redirectTarget(
        301,
        { location: 'https://m.gutenberg.org/ebooks/search.opds/?query=city' },
        searchUrl,
      ),
    ).toBe('https://m.gutenberg.org/ebooks/search.opds/?query=city')
  })

  it('resolves a relative Location against the current URL', () => {
    expect(redirectTarget(302, { Location: '/ebooks/search.opds/?query=city' }, searchUrl)).toBe(
      'http://m.gutenberg.org/ebooks/search.opds/?query=city',
    )
  })

  it('ignores a response that is not a redirect', () => {
    expect(
      redirectTarget(200, { location: 'https://m.gutenberg.org/ebooks/search.opds/?query=city' }, searchUrl),
    ).toBe('')
  })

  it('ignores a redirect that has no Location', () => {
    expect(redirectTarget(301, { 'content-length': '0' }, searchUrl)).toBe('')
  })
})
