import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiBridgeKeys } from '../../src-electron/src/ApiBridgeKeys'
import { CustomUrlOpener } from '../../src-electron/src/CustomUrlOpener'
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

describe('CustomUrlOpener', () => {
  afterEach(() => {
    delete (window as { localApi?: unknown }).localApi
  })

  it('opens a url through the desktop bridge', async () => {
    const invoke = vi.fn(async () => undefined)
    window.localApi = { invoke } as never
    const opener = new CustomUrlOpener()

    expect(opener.isBrowser).toBe(false)
    await opener.openUrl('https://example.com/help')

    expect(invoke).toHaveBeenCalledWith(ApiBridgeKeys.OpenExternalKey, 'https://example.com/help')
  })
})
