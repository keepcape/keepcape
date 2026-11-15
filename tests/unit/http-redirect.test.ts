import { describe, expect, it } from 'vitest'
import { headersForRedirectHop, redirectTarget } from '@/network/httpRedirect'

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

  it('keeps Range and User-Agent on a new host and drops Authorization', () => {
    expect(
      headersForRedirectHop(
        {
          Authorization: 'Bearer token',
          'User-Agent': 'pan.baidu.com',
        },
        'https://pan.baidu.com/rest/2.0/xpan/file',
        'https://d.pcs.baidu.com/file/abc',
        'bytes=0-7',
      ),
    ).toEqual({
      'User-Agent': 'pan.baidu.com',
      Range: 'bytes=0-7',
    })
  })

  it('keeps Authorization when the host stays the same', () => {
    expect(
      headersForRedirectHop(
        { Authorization: 'Bearer token' },
        'https://www.googleapis.com/drive/v3/files/1',
        'https://www.googleapis.com/drive/v3/files/1?alt=media',
        'bytes=0-7',
      ),
    ).toEqual({
      Authorization: 'Bearer token',
      Range: 'bytes=0-7',
    })
  })
})
