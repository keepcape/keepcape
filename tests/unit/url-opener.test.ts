import { afterEach, describe, expect, it, vi } from 'vitest'
import { DefaultUrlOpener } from '@/urlHandlers/DefaultUrlOpener'

describe('DefaultUrlOpener', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('opens a url in a new tab', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const opener = new DefaultUrlOpener()

    expect(opener.isBrowser).toBe(true)
    await opener.openUrl('https://cdn.tiefeiying.com/keepcape/docs/legal/privacy-zh.html')

    expect(open).toHaveBeenCalledWith(
      'https://cdn.tiefeiying.com/keepcape/docs/legal/privacy-zh.html',
      '_blank',
      'noopener,noreferrer',
    )
  })
})
